import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ArcadeGameRecord,
  getArcadeGameRecord,
  getArcadeRecentNames,
  MAX_PLAYER_NAME_LENGTH,
  recordArcadeScore,
  sanitizePlayerName,
} from '../utils/arcadeScores';
import {
  activateTextInputEdit,
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  shouldUseReadOnlyNavigationGuard,
  unlockTextInputOnPointerDown,
} from '../utils/tvTextInput';
import { ArcadePauseOverlay, PauseMenuOption } from './ArcadePauseOverlay';
import { releaseCanvasRef } from '../utils/arcadeCleanup';

const PAUSE_OPTIONS: readonly PauseMenuOption[] = [
  { id: 'continue', label: 'Continue' },
  { id: 'restart', label: 'Restart Round' },
  { id: 'exit', label: 'Exit' },
];

export type SoarDirection = 'up' | 'down' | 'left' | 'right';
type GamePhase = 'READY' | 'PLAYING' | 'NAME_ENTRY';
type ObstacleKind = 'pillar' | 'hurdle';

export interface SoarArcadeHandle {
  handleDirection: (dir: SoarDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface SoarArcadeOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

interface ObstacleSlot {
  active: boolean;
  kind: ObstacleKind;
  x: number; // world center x
  z: number; // world depth from camera
  halfW: number;
  height: number; // world height above ground
  hit: boolean;
}

interface PickupSlot {
  active: boolean;
  x: number;
  z: number;
  yOffset: number;
  collected: boolean;
}

type NameEntryFocus =
  | { kind: 'quick'; index: number }
  | { kind: 'input' }
  | { kind: 'save' }
  | { kind: 'skip' };

// Internal 16:9 canvas resolution & pseudo-3D projection constants
const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 360;
const CX = CANVAS_WIDTH / 2;
const CY = 148; // horizon y slightly above center for sweeping sky + deck feel
const FOV = 285;
const CAMERA_Y = 42; // camera height above ground plane (y = 0)
const PLAYER_Z = 82; // projects ground at ~y=294, cleanly above the bottom threat bar
const FAR_Z = 290;
const NEAR_CLIP_Z = 52; // just below bottom edge (y=360) of the 640x360 canvas

// Performance: cap rendering to 30fps on Android TV / Chromecast hardware
const TARGET_FRAME_INTERVAL_MS = 1000 / 30;
const MAX_FRAME_DELTA_MS = 100;

// World dimensions (corridor wider than craft for forgiving high-speed steering)
const CORRIDOR_HALF_W = 68;
const CRAFT_HALF_W = 7.5; // forgiving inner body hitbox for fair dodging
const CRAFT_VISUAL_MARGIN = 14; // keeps wide gull-wing tips inside outer rails
const CRAFT_BASE_Y = 4.5;

// Steering inertia & hop physics
const STEER_ACCEL = 225;
const STEER_MAX_SPEED = 88;
const STEER_DAMPING = 7.0;
const STEER_TAP_IMPULSE = 42;
const HW_HOLD_SAFETY_MS = 560;
const HOP_VELOCITY = 68;
const HOP_GRAVITY = 190;
const HURDLE_CLEAR_Y = 9.5;

// Core loop: 30-second stages & threat proximity bar (0..100)
const STAGE_DURATION_SEC = 30;
const CLEAN_STAGE_THREAT_FILL = 92; // reaches ~92% at 30s if clean -> clears right before 100%
const BASE_FORWARD_SPEED = 56;
const SPEED_PER_STAGE = 14;
const MAX_FORWARD_SPEED = 168;
const HIT_SLOW_MULT = 0.55;
const HIT_SLOW_DURATION_SEC = 0.65;
const HIT_INVULN_SEC = 0.78;
const HIT_THREAT_PENALTY = 28;
const PICKUP_THREAT_RELIEF = 7;

// Scoring: stagesCleared * 100 + distanceFlown + pickupsCollected * 25
const STAGE_CLEAR_SCORE = 100;
const PICKUP_SCORE = 25;

// Fixed object pool sizes (zero per-frame allocations)
const OBSTACLE_POOL_SIZE = 16;
const PICKUP_POOL_SIZE = 8;
const GROUND_GRID_LINES = 12;

// Crisp cyan-white monochrome line palette (no shadowBlur / filters / gradients)
const BG_COLOR = '#050608';
const LINE_BRIGHT = '#ECFBFF';
const LINE_CYAN = '#8DE9F8';

function createObstaclePool(): ObstacleSlot[] {
  const pool: ObstacleSlot[] = [];
  for (let i = 0; i < OBSTACLE_POOL_SIZE; i++) {
    pool.push({
      active: false,
      kind: 'pillar',
      x: 0,
      z: FAR_Z,
      halfW: 6,
      height: 26,
      hit: false,
    });
  }
  return pool;
}

function createPickupPool(): PickupSlot[] {
  const pool: PickupSlot[] = [];
  for (let i = 0; i < PICKUP_POOL_SIZE; i++) {
    pool.push({
      active: false,
      x: 0,
      z: FAR_Z,
      yOffset: 6,
      collected: false,
    });
  }
  return pool;
}

function mapHorizontalKey(e: KeyboardEvent): 'left' | 'right' | null {
  if (
    e.key === 'ArrowLeft' ||
    e.key === 'Left' ||
    e.key === 'DPadLeft' ||
    e.code === 'ArrowLeft' ||
    e.keyCode === 21 ||
    e.keyCode === 37
  ) {
    return 'left';
  }
  if (
    e.key === 'ArrowRight' ||
    e.key === 'Right' ||
    e.key === 'DPadRight' ||
    e.code === 'ArrowRight' ||
    e.keyCode === 22 ||
    e.keyCode === 39
  ) {
    return 'right';
  }
  return null;
}

const RIGHT_STICK_DEADZONE = 0.18;

function mapUpKey(e: KeyboardEvent): boolean {
  return (
    e.key === 'ArrowUp' ||
    e.key === 'Up' ||
    e.key === 'DPadUp' ||
    e.code === 'ArrowUp' ||
    e.keyCode === 19 ||
    e.keyCode === 38
  );
}

function mapConfirmKey(e: KeyboardEvent): boolean {
  return (
    e.key === 'Enter' ||
    e.key === 'NumpadEnter' ||
    e.key === 'Select' ||
    e.key === 'Accept' ||
    e.code === 'Enter' ||
    e.code === 'NumpadEnter' ||
    e.keyCode === 13 ||
    e.keyCode === 23 ||
    e.keyCode === 66
  );
}

function readSoarRightStick(): { x: number; y: number } {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return { x: 0, y: 0 };
  }
  try {
    const pads = navigator.getGamepads();
    if (!pads) return { x: 0, y: 0 };
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad || !pad.connected || pad.axes.length < 4) continue;
      const rx =
        typeof pad.axes[2] === 'number' && Number.isFinite(pad.axes[2])
          ? pad.axes[2]
          : 0;
      const ry =
        typeof pad.axes[3] === 'number' && Number.isFinite(pad.axes[3])
          ? pad.axes[3]
          : 0;
      if (
        Math.abs(rx) >= RIGHT_STICK_DEADZONE ||
        Math.abs(ry) >= RIGHT_STICK_DEADZONE
      ) {
        return {
          x: Math.abs(rx) >= RIGHT_STICK_DEADZONE ? rx : 0,
          y: Math.abs(ry) >= RIGHT_STICK_DEADZONE ? ry : 0,
        };
      }
    }
  } catch {
    // Ignore sandboxed Gamepad API errors
  }
  return { x: 0, y: 0 };
}

function depthAlpha(z: number, minAlpha: number, maxAlpha: number): number {
  const span = FAR_Z - NEAR_CLIP_Z;
  const t = 1 - Math.max(0, Math.min(1, (z - NEAR_CLIP_Z) / span));
  return minAlpha + (maxAlpha - minAlpha) * t * t;
}

export const SoarArcadeOverlay = forwardRef<
  SoarArcadeHandle,
  SoarArcadeOverlayProps
>(({ onBackToArcade, onScoreSaved }, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastRafMsRef = useRef<number>(0);
  const frameAccumMsRef = useRef<number>(0);
  const startLoopRef = useRef<() => void>(() => {});
  const isHiddenRef = useRef<boolean>(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );

  // All mutable physics, pools & HUD values live strictly inside refs
  const phaseRef = useRef<GamePhase>('READY');
  const isPausedRef = useRef<boolean>(false);
  const pauseFocusRef = useRef<number>(0);
  const stageRef = useRef<number>(1);
  const stagesClearedRef = useRef<number>(0);
  const stageElapsedSecRef = useRef<number>(0);
  const distanceRef = useRef<number>(0);
  const pickupsCountRef = useRef<number>(0);
  const scoreRef = useRef<number>(0);
  const threatRef = useRef<number>(0); // 0..100
  const gridOffsetRef = useRef<number>(0);
  const spawnTimerRef = useRef<number>(0.45);
  const pickupTimerRef = useRef<number>(1.3);
  const hitSlowSecRef = useRef<number>(0);
  const hitInvulnSecRef = useRef<number>(0);
  const stageFlashSecRef = useRef<number>(0);
  const pulseClockRef = useRef<number>(0);

  // Player craft physics
  const craftXRef = useRef<number>(0);
  const craftVxRef = useRef<number>(0);
  const craftYRef = useRef<number>(0); // height above ground when hopping
  const craftVyRef = useRef<number>(0);

  // Pooled world entities (no per-frame allocation)
  const obstaclesRef = useRef<ObstacleSlot[]>(createObstaclePool());
  const pickupsRef = useRef<PickupSlot[]>(createPickupPool());

  // Reusable projection scratch object (zero allocation per vertex)
  const projRef = useRef<{ x: number; y: number; s: number }>({ x: 0, y: 0, s: 1 });

  // Smooth hold steering flags
  const kbLeftHeldRef = useRef<boolean>(false);
  const kbRightHeldRef = useRef<boolean>(false);
  const hwLeftHeldUntilRef = useRef<number>(0);
  const hwRightHeldUntilRef = useRef<number>(0);

  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  // Lightweight React state synced only when HUD numbers or phase change
  const [phase, setPhase] = useState<GamePhase>('READY');
  const [stage, setStage] = useState<number>(1);
  const [timeLeftSec, setTimeLeftSec] = useState<number>(STAGE_DURATION_SEC);
  const [score, setScore] = useState<number>(0);
  const [threatPct, setThreatPct] = useState<number>(0);
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord('soar')
  );
  const [recentNames, setRecentNames] = useState<string[]>(() =>
    getArcadeRecentNames()
  );
  const [lastRunSummary, setLastRunSummary] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string>('');
  const [readyFocus, setReadyFocus] = useState<'start' | 'back'>('start');
  const [nameFocus, setNameFocus] = useState<NameEntryFocus>({ kind: 'input' });
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [pauseFocus, setPauseFocus] = useState<number>(0);

  const highScore = record.highScore;
  const isNewTopPending = score > highScore;

  // Last pushed HUD values to avoid redundant setState calls
  const hudCacheRef = useRef({
    stage: 1,
    timeLeft: STAGE_DURATION_SEC,
    score: 0,
    threat: 0,
  });

  const recentNamesRef = useRef(recentNames);
  recentNamesRef.current = recentNames;
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;
  const readyFocusRef = useRef(readyFocus);
  readyFocusRef.current = readyFocus;
  const nameFocusRef = useRef(nameFocus);
  nameFocusRef.current = nameFocus;

  const project = useCallback((wx: number, wy: number, wz: number) => {
    const safeZ = wz < NEAR_CLIP_Z ? NEAR_CLIP_Z : wz;
    const scale = FOV / safeZ;
    const out = projRef.current;
    out.s = scale;
    out.x = CX + wx * scale;
    out.y = CY + (CAMERA_Y - wy) * scale;
    return out;
  }, []);

  const clearHoldFlags = useCallback(() => {
    kbLeftHeldRef.current = false;
    kbRightHeldRef.current = false;
    hwLeftHeldUntilRef.current = 0;
    hwRightHeldUntilRef.current = 0;
  }, []);

  const clearPools = useCallback(() => {
    const obs = obstaclesRef.current;
    for (let i = 0; i < obs.length; i++) {
      obs[i].active = false;
      obs[i].hit = false;
    }
    const pics = pickupsRef.current;
    for (let i = 0; i < pics.length; i++) {
      pics[i].active = false;
      pics[i].collected = false;
    }
  }, []);

  const spawnObstacle = useCallback((zDepth: number) => {
    const pool = obstaclesRef.current;
    let slot: ObstacleSlot | null = null;
    for (let i = 0; i < pool.length; i++) {
      if (!pool[i].active) {
        slot = pool[i];
        break;
      }
    }
    if (!slot) return;

    const hurdleChance = stageRef.current >= 2 ? 0.34 : 0.28;
    const isHurdle = Math.random() < hurdleChance;
    slot.active = true;
    slot.hit = false;
    slot.z = zDepth;
    if (isHurdle) {
      slot.kind = 'hurdle';
      slot.halfW = 16 + Math.random() * 10;
      slot.height = 9.5;
      const maxOffset = CORRIDOR_HALF_W - slot.halfW - 4;
      slot.x = (Math.random() * 2 - 1) * maxOffset;
    } else {
      slot.kind = 'pillar';
      slot.halfW = 6.5 + Math.random() * 4;
      slot.height = 24 + Math.random() * 14;
      const maxOffset = CORRIDOR_HALF_W - slot.halfW - 2;
      slot.x = (Math.random() * 2 - 1) * maxOffset;
    }
  }, []);

  const spawnPickup = useCallback((zDepth: number) => {
    const pool = pickupsRef.current;
    let slot: PickupSlot | null = null;
    for (let i = 0; i < pool.length; i++) {
      if (!pool[i].active) {
        slot = pool[i];
        break;
      }
    }
    if (!slot) return;
    slot.active = true;
    slot.collected = false;
    slot.z = zDepth;
    slot.x = (Math.random() * 2 - 1) * (CORRIDOR_HALF_W - 10);
    slot.yOffset = 6.5;
  }, []);

  const computeTotalScore = useCallback(() => {
    return (
      stagesClearedRef.current * STAGE_CLEAR_SCORE +
      Math.floor(distanceRef.current) +
      pickupsCountRef.current * PICKUP_SCORE
    );
  }, []);

  const syncHud = useCallback((force = false) => {
    const nextStage = stageRef.current;
    const nextTime = Math.max(
      0,
      Math.ceil(STAGE_DURATION_SEC - stageElapsedSecRef.current)
    );
    const nextScore = scoreRef.current;
    const nextThreat = Math.round(
      Math.max(0, Math.min(100, threatRef.current))
    );
    const cache = hudCacheRef.current;

    if (force || cache.stage !== nextStage) {
      cache.stage = nextStage;
      setStage(nextStage);
    }
    if (force || cache.timeLeft !== nextTime) {
      cache.timeLeft = nextTime;
      setTimeLeftSec(nextTime);
    }
    if (force || cache.score !== nextScore) {
      cache.score = nextScore;
      setScore(nextScore);
    }
    if (force || cache.threat !== nextThreat) {
      cache.threat = nextThreat;
      setThreatPct(nextThreat);
    }
  }, []);

  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Solid #050608 background (no gradients, no filters, no shadowBlur)
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const threatRatio = Math.max(0, Math.min(1, threatRef.current / 100));
    const hitFlash = hitSlowSecRef.current > 0;
    const pulse = 0.5 + 0.5 * Math.sin(pulseClockRef.current * 8.5);

    // 2. Moving horizontal ground grid lines (modest count for TV 11 performance)
    ctx.lineWidth = 1;
    const zSpan = FAR_Z - NEAR_CLIP_Z;
    const spacing = zSpan / GROUND_GRID_LINES;
    const offset = gridOffsetRef.current % spacing;
    for (let i = 0; i < GROUND_GRID_LINES; i++) {
      const z = NEAR_CLIP_Z + i * spacing + (spacing - offset);
      if (z > FAR_Z) continue;
      const pL = project(-CORRIDOR_HALF_W * 1.4, 0, z);
      const y = pL.y;
      const alpha = depthAlpha(z, 0.08, 0.34);
      ctx.strokeStyle = `rgba(141, 233, 248, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(CANVAS_WIDTH, y);
      ctx.stroke();
    }

    // 4. Converging corridor rails + subtle lane markers (steady ground frame)
    const railXs = [
      -CORRIDOR_HALF_W,
      -CORRIDOR_HALF_W * 0.5,
      0,
      CORRIDOR_HALF_W * 0.5,
      CORRIDOR_HALF_W,
    ];
    for (let i = 0; i < railXs.length; i++) {
      const rx = railXs[i];
      const isOuter = i === 0 || i === railXs.length - 1;
      const pFar = project(rx, 0, FAR_Z);
      const fx = pFar.x;
      const fy = pFar.y;
      const pNear = project(rx, 0, NEAR_CLIP_Z);
      const nx = pNear.x;
      const ny = pNear.y;
      ctx.lineWidth = isOuter ? 1.5 : 1;
      ctx.strokeStyle = isOuter
        ? 'rgba(236, 251, 255, 0.52)'
        : 'rgba(141, 233, 248, 0.14)';
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(nx, ny);
      ctx.stroke();
    }

    // 5. Subtle pursuit wireframe speed lines along sides (tighten faintly as threat climbs)
    const sideInset = (1 - threatRatio) * 16;
    const speedLineAlpha =
      0.12 + threatRatio * 0.24 + (threatRatio > 0.72 ? pulse * 0.12 : 0);
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(236, 251, 255, ${speedLineAlpha.toFixed(3)})`;
    for (let s = 0; s < 2; s++) {
      const z = NEAR_CLIP_Z + ((s * (zSpan * 0.5) + (zSpan - (gridOffsetRef.current % zSpan))) % zSpan);
      const pLeftBase = project(-CORRIDOR_HALF_W - 8 + sideInset * 0.3, 0, z);
      const lx = pLeftBase.x;
      const ly = pLeftBase.y;
      const pLeftTop = project(-CORRIDOR_HALF_W - 8 + sideInset * 0.3, 46, z);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(pLeftTop.x, pLeftTop.y);
      ctx.stroke();

      const pRightBase = project(CORRIDOR_HALF_W + 8 - sideInset * 0.3, 0, z);
      const rx = pRightBase.x;
      const ry = pRightBase.y;
      const pRightTop = project(CORRIDOR_HALF_W + 8 - sideInset * 0.3, 46, z);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(pRightTop.x, pRightTop.y);
      ctx.stroke();
    }

    // 6. Draw wireframe obstacles (back-to-front ordering using 3 zero-allocation depth bands)
    const obsPool = obstaclesRef.current;
    for (let band = 0; band < 3; band++) {
      const bandMin = band === 0 ? 185 : band === 1 ? 115 : 0;
      const bandMax = band === 0 ? FAR_Z + 5 : band === 1 ? 185 : 115;
      for (let i = 0; i < obsPool.length; i++) {
        const ob = obsPool[i];
        if (!ob.active || ob.z < bandMin || ob.z >= bandMax || ob.z <= NEAR_CLIP_Z) {
          continue;
        }
        const alpha = depthAlpha(ob.z, 0.22, 0.96) * (ob.hit ? 0.35 : 1);
        const zFront = ob.z;
        const zBack = Math.min(FAR_Z, ob.z + (ob.kind === 'hurdle' ? 4 : 10));

        const bL = project(ob.x - ob.halfW, 0, zFront);
        const blx = bL.x;
        const bly = bL.y;
        const bR = project(ob.x + ob.halfW, 0, zFront);
        const brx = bR.x;
        const bry = bR.y;
        const tL = project(ob.x - ob.halfW, ob.height, zFront);
        const tlx = tL.x;
        const tly = tL.y;
        const tR = project(ob.x + ob.halfW, ob.height, zFront);
        const trx = tR.x;
        const try_ = tR.y;

        ctx.lineWidth = ob.z < 125 ? 1.8 : 1.1;
        ctx.strokeStyle =
          ob.kind === 'hurdle'
            ? `rgba(141, 233, 248, ${alpha.toFixed(3)})`
            : `rgba(236, 251, 255, ${alpha.toFixed(3)})`;

        // Front face wireframe
        ctx.beginPath();
        ctx.moveTo(blx, bly);
        ctx.lineTo(tlx, tly);
        ctx.lineTo(trx, try_);
        ctx.lineTo(brx, bry);
        ctx.closePath();
        ctx.stroke();

        // Top depth wireframe (gives crisp pseudo-3D readability)
        const btL = project(ob.x - ob.halfW, ob.height, zBack);
        const btlx = btL.x;
        const btly = btL.y;
        const btR = project(ob.x + ob.halfW, ob.height, zBack);
        const btrx = btR.x;
        const btry = btR.y;

        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tlx, tly);
        ctx.lineTo(btlx, btly);
        ctx.lineTo(btrx, btry);
        ctx.lineTo(trx, try_);
        ctx.stroke();

        if (ob.kind === 'hurdle') {
          // Double line signals low barrier is hoppable with OK
          const midY = (tly + bly) * 0.5;
          ctx.beginPath();
          ctx.moveTo(blx, midY);
          ctx.lineTo(brx, midY);
          ctx.stroke();
        }
      }
    }

    // 7. Draw glowing diamond boost/light pickups (lines only, no shadowBlur)
    const picPool = pickupsRef.current;
    for (let i = 0; i < picPool.length; i++) {
      const pic = picPool[i];
      if (!pic.active || pic.collected || pic.z <= NEAR_CLIP_Z) continue;
      const bob = Math.sin(pulseClockRef.current * 4.5 + i) * 1.4;
      const p = project(pic.x, pic.yOffset + bob, pic.z);
      const r = Math.max(3, Math.min(18, 2.8 * p.s));
      const alpha = depthAlpha(pic.z, 0.28, 0.98);

      ctx.lineWidth = 1.6;
      ctx.strokeStyle = `rgba(141, 233, 248, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x + r * 0.78, p.y);
      ctx.lineTo(p.x, p.y + r);
      ctx.lineTo(p.x - r * 0.78, p.y);
      ctx.closePath();
      ctx.stroke();

      // Inner crisp white diamond core
      const ir = r * 0.45;
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = `rgba(236, 251, 255, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - ir);
      ctx.lineTo(p.x + ir * 0.78, p.y);
      ctx.lineTo(p.x, p.y + ir);
      ctx.lineTo(p.x - ir * 0.78, p.y);
      ctx.closePath();
      ctx.stroke();
    }

    // 8. Single-stroke gull-wing glider silhouette (level straight, banks into left/right turns)
    if (phaseRef.current === 'PLAYING' || phaseRef.current === 'READY') {
      const shadowP = project(craftXRef.current, 0.2, PLAYER_Z);
      const sx = shadowP.x;
      const sy = shadowP.y;
      const shadowW = Math.max(14, 38 * (1 - craftYRef.current / 36));

      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(141, 233, 248, 0.30)';
      ctx.beginPath();
      ctx.moveTo(sx - shadowW, sy);
      ctx.lineTo(sx + shadowW, sy);
      ctx.stroke();

      const craftP = project(
        craftXRef.current,
        CRAFT_BASE_Y + craftYRef.current,
        PLAYER_Z
      );
      const bank = Math.max(
        -0.38,
        Math.min(0.38, (craftVxRef.current / STEER_MAX_SPEED) * 0.38)
      );

      ctx.save();
      ctx.translate(craftP.x, craftP.y);
      ctx.rotate(bank);
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = hitFlash ? 'rgba(255, 255, 255, 0.55)' : LINE_BRIGHT;
      ctx.beginPath();
      ctx.moveTo(-46, 6);
      ctx.quadraticCurveTo(-28, -5, -10, -3);
      ctx.lineTo(0, 10);
      ctx.lineTo(10, -3);
      ctx.quadraticCurveTo(28, -5, 46, 6);
      ctx.stroke();
      ctx.restore();
    }

    // 9. Stage clear crisp line-art banner
    if (phaseRef.current === 'PLAYING' && stageFlashSecRef.current > 0) {
      const a = Math.min(1, stageFlashSecRef.current / 0.45);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '300 22px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = `rgba(236, 251, 255, ${(a * 0.92).toFixed(3)})`;
      ctx.fillText(`Stage ${stageRef.current}`, CX, CY - 44);
    }

    // 10. Hit border flash cue
    if (hitFlash) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(236, 251, 255, 0.48)';
      ctx.strokeRect(2, 2, CANVAS_WIDTH - 4, CANVAS_HEIGHT - 16);
    }

    // 11. Bottom threat proximity bar (clean high-contrast line bar)
    const barX = 16;
    const barY = CANVAS_HEIGHT - 12;
    const barW = CANVAS_WIDTH - 32;
    const barH = 4;
    ctx.strokeStyle = 'rgba(141, 233, 248, 0.32)';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barH);

    const fillW = Math.max(0, Math.min(barW, barW * threatRatio));
    if (fillW > 0) {
      const fillAlpha = threatRatio > 0.72 ? 0.75 + pulse * 0.25 : 0.85;
      ctx.fillStyle =
        threatRatio > 0.72
          ? `rgba(236, 251, 255, ${fillAlpha.toFixed(3)})`
          : `rgba(141, 233, 248, ${fillAlpha.toFixed(3)})`;
      ctx.fillRect(barX, barY, fillW, barH);
    }
  }, [project]);

  const blurNameInputClean = useCallback(() => {
    const el = nameInputRef.current;
    if (!el) return;
    armTextInputBorderOnly(el);
    if (document.activeElement === el) {
      el.blur();
    }
  }, []);

  const resetRunState = useCallback(
    (nextPhase: GamePhase) => {
      clearHoldFlags();
      clearPools();
      stageRef.current = 1;
      stagesClearedRef.current = 0;
      stageElapsedSecRef.current = 0;
      distanceRef.current = 0;
      pickupsCountRef.current = 0;
      scoreRef.current = 0;
      threatRef.current = 0;
      gridOffsetRef.current = 0;
      spawnTimerRef.current = 0.5;
      pickupTimerRef.current = 1.4;
      hitSlowSecRef.current = 0;
      hitInvulnSecRef.current = 0;
      stageFlashSecRef.current = nextPhase === 'PLAYING' ? 1.15 : 0;
      craftXRef.current = 0;
      craftVxRef.current = 0;
      craftYRef.current = 0;
      craftVyRef.current = 0;
      phaseRef.current = nextPhase;
      setPhase(nextPhase);
      syncHud(true);
      renderFrame();
    },
    [clearHoldFlags, clearPools, syncHud, renderFrame]
  );

  const startRun = useCallback(() => {
    blurNameInputClean();
    setLastRunSummary(null);
    resetRunState('PLAYING');
    startLoopRef.current();
  }, [blurNameInputClean, resetRunState]);

  const enterNameEntry = useCallback(() => {
    clearHoldFlags();
    const finalScore = computeTotalScore();
    scoreRef.current = finalScore;
    syncHud(true);
    phaseRef.current = 'NAME_ENTRY';
    const names = getArcadeRecentNames();
    setRecentNames(names);
    recentNamesRef.current = names;
    setPlayerName('');
    playerNameRef.current = '';
    setLastRunSummary(
      `Stage ${stageRef.current} · ${pickupsCountRef.current} pickups · ${Math.floor(distanceRef.current)}m`
    );
    setNameFocus(
      names.length > 0 ? { kind: 'quick', index: 0 } : { kind: 'input' }
    );
    setPhase('NAME_ENTRY');
  }, [clearHoldFlags, computeTotalScore, syncHud]);

  const commitScoreWithName = useCallback(
    (rawName: string) => {
      const finalScore = scoreRef.current;
      const cleanName = sanitizePlayerName(rawName) || 'Player';
      blurNameInputClean();
      const result = recordArcadeScore('soar', cleanName, finalScore);
      setRecord(result.record);
      setRecentNames(result.recentNames);
      recentNamesRef.current = result.recentNames;
      setLastRunSummary(
        result.isNewTopScore
          ? `Last run: ${finalScore} · New #1 by ${cleanName}`
          : `Last run: ${finalScore} · Saved as ${cleanName}`
      );
      setReadyFocus('start');
      resetRunState('READY');
      onScoreSavedRef.current?.(result.record);
    },
    [blurNameInputClean, resetRunState]
  );

  const skipScoreRecording = useCallback(() => {
    const finalScore = scoreRef.current;
    blurNameInputClean();
    setLastRunSummary(`Last run: ${finalScore} · Skipped`);
    setReadyFocus('start');
    resetRunState('READY');
  }, [blurNameInputClean, resetRunState]);

  const triggerHop = useCallback(() => {
    if (craftYRef.current <= 0.05 && craftVyRef.current === 0) {
      craftVyRef.current = HOP_VELOCITY;
    }
  }, []);

  const handleDirection = useCallback(
    (dir: SoarDirection) => {
      if (isPausedRef.current) {
        if (dir === 'up' || dir === 'left') {
          const next = (pauseFocusRef.current - 1 + PAUSE_OPTIONS.length) % PAUSE_OPTIONS.length;
          pauseFocusRef.current = next;
          setPauseFocus(next);
        } else if (dir === 'down' || dir === 'right') {
          const next = (pauseFocusRef.current + 1) % PAUSE_OPTIONS.length;
          pauseFocusRef.current = next;
          setPauseFocus(next);
        }
        return;
      }

      const currentPhase = phaseRef.current;

      if (currentPhase === 'PLAYING') {
        if (dir === 'left' || dir === 'right') {
          const now = performance.now();
          const isHeld =
            dir === 'left'
              ? kbLeftHeldRef.current || hwLeftHeldUntilRef.current > now
              : kbRightHeldRef.current || hwRightHeldUntilRef.current > now;
          if (!isHeld) {
            craftVxRef.current +=
              dir === 'left' ? -STEER_TAP_IMPULSE : STEER_TAP_IMPULSE;
          }
        } else if (dir === 'up') {
          triggerHop();
        }
        return;
      }

      if (currentPhase === 'READY') {
        if (dir === 'up' || dir === 'down') {
          setReadyFocus((prev) => (prev === 'start' ? 'back' : 'start'));
        }
        return;
      }

      if (currentPhase === 'NAME_ENTRY') {
        const names = recentNamesRef.current;
        const current = nameFocusRef.current;
        const hasQuick = names.length > 0;

        if (current.kind === 'quick') {
          if (dir === 'left' && current.index > 0) {
            setNameFocus({ kind: 'quick', index: current.index - 1 });
          } else if (dir === 'right' && current.index < names.length - 1) {
            setNameFocus({ kind: 'quick', index: current.index + 1 });
          } else if (dir === 'down') {
            setNameFocus({ kind: 'input' });
          }
          return;
        }

        if (current.kind === 'input') {
          if (dir === 'up' && hasQuick) {
            setNameFocus({ kind: 'quick', index: 0 });
          } else if (dir === 'down' || dir === 'right') {
            setNameFocus({ kind: 'save' });
          }
          return;
        }

        if (current.kind === 'save') {
          if (dir === 'up' || dir === 'left') {
            setNameFocus({ kind: 'input' });
          } else if (dir === 'right') {
            setNameFocus({ kind: 'skip' });
          }
          return;
        }

        if (current.kind === 'skip') {
          if (dir === 'up') {
            setNameFocus({ kind: 'input' });
          } else if (dir === 'left') {
            setNameFocus({ kind: 'save' });
          }
        }
      }
    },
    [triggerHop]
  );

  const exitGame = useCallback(() => {
    isPausedRef.current = false;
    setIsPaused(false);
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
    }
    clearHoldFlags();
    onBackToArcadeRef.current();
  }, [clearHoldFlags]);

  const openPause = useCallback(() => {
    if (phaseRef.current !== 'PLAYING') return;
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    clearHoldFlags();
    pauseFocusRef.current = 0;
    setPauseFocus(0);
    isPausedRef.current = true;
    setIsPaused(true);
  }, [clearHoldFlags]);

  const closePause = useCallback(() => {
    if (!isPausedRef.current) return;
    isPausedRef.current = false;
    setIsPaused(false);
    clearHoldFlags();
    lastRafMsRef.current = performance.now();
    frameAccumMsRef.current = 0;
    startLoopRef.current();
  }, [clearHoldFlags]);

  const handlePauseSelect = useCallback(
    (id: PauseMenuOption['id']) => {
      if (id === 'continue') {
        closePause();
      } else if (id === 'restart') {
        isPausedRef.current = false;
        setIsPaused(false);
        startRun();
      } else if (id === 'exit') {
        exitGame();
      }
    },
    [closePause, startRun, exitGame]
  );

  const handleConfirm = useCallback(() => {
    if (isPausedRef.current) {
      const option = PAUSE_OPTIONS[pauseFocusRef.current];
      if (option) handlePauseSelect(option.id);
      return;
    }

    const currentPhase = phaseRef.current;

    if (currentPhase === 'READY') {
      if (readyFocusRef.current === 'back') {
        onBackToArcadeRef.current();
      } else {
        startRun();
      }
      return;
    }

    if (currentPhase === 'PLAYING') {
      triggerHop();
      return;
    }

    if (currentPhase === 'NAME_ENTRY') {
      const current = nameFocusRef.current;
      if (current.kind === 'quick') {
        const chosen = recentNamesRef.current[current.index];
        if (chosen) commitScoreWithName(chosen);
      } else if (current.kind === 'input') {
        if (nameInputRef.current) {
          activateTextInputEdit(nameInputRef.current);
        }
      } else if (current.kind === 'save') {
        commitScoreWithName(playerNameRef.current);
      } else if (current.kind === 'skip') {
        skipScoreRecording();
      }
    }
  }, [startRun, triggerHop, commitScoreWithName, skipScoreRecording, handlePauseSelect]);

  const handleBack = useCallback(() => {
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
      return;
    }
    if (isPausedRef.current) {
      closePause();
      return;
    }
    if (phaseRef.current === 'PLAYING') {
      openPause();
      return;
    }
    clearHoldFlags();
    onBackToArcadeRef.current();
  }, [clearHoldFlags, closePause, openPause]);

  const handleHome = useCallback((): boolean => {
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
      return true;
    }
    if (isPausedRef.current) {
      return true;
    }
    if (phaseRef.current === 'PLAYING') {
      openPause();
      return true;
    }
    return false;
  }, [openPause]);

  useImperativeHandle(
    ref,
    () => ({
      handleDirection,
      handleConfirm,
      handleBack,
      handleHome,
    }),
    [handleDirection, handleConfirm, handleBack, handleHome]
  );

  // Sync visual DOM focus when navigating name input inside NAME_ENTRY
  useEffect(() => {
    if (phase !== 'NAME_ENTRY') return;
    const el = nameInputRef.current;
    if (!el) return;
    if (nameFocus.kind === 'input') {
      if (document.activeElement !== el) {
        armTextInputBorderOnly(el);
        el.focus({ preventScroll: true });
      }
    } else if (document.activeElement === el) {
      armTextInputBorderOnly(el);
      el.blur();
    }
  }, [phase, nameFocus]);

  // Explicitly notify native MainActivity while Soar is mounted so
  // KEYCODE_DPAD_UP/DOWN/LEFT/RIGHT/CENTER always forward into the WebView.
  useEffect(() => {
    try {
      window.AmbientHomeGuard?.setGameModalActive?.(true);
    } catch {
      // Ignore native bridge call errors
    }
  }, []);

  // Smooth hold-to-steer listeners for keyboard, native Android TV D-pad & gamepad
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPausedRef.current || phaseRef.current !== 'PLAYING') return;
      const dir = mapHorizontalKey(e);
      if (dir === 'left') kbLeftHeldRef.current = true;
      if (dir === 'right') kbRightHeldRef.current = true;
      if (!e.repeat && (mapUpKey(e) || mapConfirmKey(e))) {
        triggerHop();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const dir = mapHorizontalKey(e);
      if (dir === 'left') kbLeftHeldRef.current = false;
      if (dir === 'right') kbRightHeldRef.current = false;
    };

    const onHwDpad = (e: Event) => {
      if (isPausedRef.current || phaseRef.current !== 'PLAYING') return;
      const raw = (
        e as CustomEvent<'left' | 'right' | 'up' | 'down' | { dir?: string }>
      ).detail;
      const dir = typeof raw === 'string' ? raw : raw?.dir;
      const until = performance.now() + HW_HOLD_SAFETY_MS;
      if (dir === 'left') {
        hwLeftHeldUntilRef.current = until;
        hwRightHeldUntilRef.current = 0;
      } else if (dir === 'right') {
        hwRightHeldUntilRef.current = until;
        hwLeftHeldUntilRef.current = 0;
      } else if (dir === 'up') {
        triggerHop();
      }
    };

    const onHwDpadUp = (e: Event) => {
      const raw = (e as CustomEvent<{ dir?: string }>).detail;
      if (!raw || raw.dir === 'left') hwLeftHeldUntilRef.current = 0;
      if (!raw || raw.dir === 'right') hwRightHeldUntilRef.current = 0;
    };

    const onBlurOrHidden = () => {
      if (document.visibilityState === 'hidden' || !document.hasFocus()) {
        clearHoldFlags();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('tv-hardware-dpad', onHwDpad);
    window.addEventListener('tv-hardware-dpad-up', onHwDpadUp);
    window.addEventListener('blur', onBlurOrHidden);
    document.addEventListener('visibilitychange', onBlurOrHidden);

    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('tv-hardware-dpad', onHwDpad);
      window.removeEventListener('tv-hardware-dpad-up', onHwDpadUp);
      window.removeEventListener('blur', onBlurOrHidden);
      document.removeEventListener('visibilitychange', onBlurOrHidden);
      clearHoldFlags();
    };
  }, [clearHoldFlags, triggerHop]);

  // Capped 30fps rAF loop with background pause & watchdog compatibility
  useEffect(() => {
    resetRunState('READY');
    lastRafMsRef.current = performance.now();
    frameAccumMsRef.current = 0;

    const stepSimulation = (dtSec: number, nowMs: number) => {
      pulseClockRef.current += dtSec;

      if (phaseRef.current !== 'PLAYING') {
        // Gentle idle horizon glide on the Start screen
        gridOffsetRef.current += 16 * dtSec;
        return;
      }

      if (hitSlowSecRef.current > 0) {
        hitSlowSecRef.current = Math.max(0, hitSlowSecRef.current - dtSec);
      }
      if (hitInvulnSecRef.current > 0) {
        hitInvulnSecRef.current = Math.max(0, hitInvulnSecRef.current - dtSec);
      }
      if (stageFlashSecRef.current > 0) {
        stageFlashSecRef.current = Math.max(0, stageFlashSecRef.current - dtSec);
      }

      // 1. Forward speed & stage progression
      const stageSpeed = Math.min(
        MAX_FORWARD_SPEED,
        BASE_FORWARD_SPEED + (stageRef.current - 1) * SPEED_PER_STAGE
      );
      const speed =
        hitSlowSecRef.current > 0 ? stageSpeed * HIT_SLOW_MULT : stageSpeed;
      const moveZ = speed * dtSec;

      gridOffsetRef.current += moveZ;
      distanceRef.current += moveZ * 0.22;

      // 2. 30-second stage timer & steady threat fill (~92% clean fill at 30s)
      stageElapsedSecRef.current += dtSec;
      const threatFillRate = CLEAN_STAGE_THREAT_FILL / STAGE_DURATION_SEC;
      threatRef.current = Math.min(
        100,
        threatRef.current + threatFillRate * dtSec
      );

      if (threatRef.current >= 100) {
        enterNameEntry();
        return;
      }

      if (stageElapsedSecRef.current >= STAGE_DURATION_SEC) {
        stagesClearedRef.current += 1;
        stageRef.current += 1;
        stageElapsedSecRef.current = 0;
        threatRef.current = Math.max(0, threatRef.current - 72);
        stageFlashSecRef.current = 1.35;
      }

      // 3. Smooth inertia steering merging keyboard, native D-pad, and right stick (axes[2]/axes[3])
      const rightStick = readSoarRightStick();
      const leftHeld =
        kbLeftHeldRef.current ||
        hwLeftHeldUntilRef.current > nowMs ||
        rightStick.x <= -RIGHT_STICK_DEADZONE;
      const rightHeld =
        kbRightHeldRef.current ||
        hwRightHeldUntilRef.current > nowMs ||
        rightStick.x >= RIGHT_STICK_DEADZONE;

      if (rightStick.y <= -0.45) {
        triggerHop();
      }

      if (leftHeld && !rightHeld) {
        const strength =
          rightStick.x <= -RIGHT_STICK_DEADZONE ? Math.min(1, Math.abs(rightStick.x)) : 1;
        craftVxRef.current -= STEER_ACCEL * Math.max(0.65, strength) * dtSec;
      } else if (rightHeld && !leftHeld) {
        const strength =
          rightStick.x >= RIGHT_STICK_DEADZONE ? Math.min(1, Math.abs(rightStick.x)) : 1;
        craftVxRef.current += STEER_ACCEL * Math.max(0.65, strength) * dtSec;
      } else {
        craftVxRef.current *= Math.max(0, 1 - STEER_DAMPING * dtSec);
        if (Math.abs(craftVxRef.current) < 0.25) {
          craftVxRef.current = 0;
        }
      }

      if (craftVxRef.current > STEER_MAX_SPEED) {
        craftVxRef.current = STEER_MAX_SPEED;
      } else if (craftVxRef.current < -STEER_MAX_SPEED) {
        craftVxRef.current = -STEER_MAX_SPEED;
      }

      const maxCraftX = CORRIDOR_HALF_W - CRAFT_VISUAL_MARGIN;
      craftXRef.current += craftVxRef.current * dtSec;
      if (craftXRef.current < -maxCraftX) {
        craftXRef.current = -maxCraftX;
        craftVxRef.current *= -0.15;
      } else if (craftXRef.current > maxCraftX) {
        craftXRef.current = maxCraftX;
        craftVxRef.current *= -0.15;
      }

      // 4. Short hop vertical physics (clears low wireframe hurdles)
      if (craftYRef.current > 0 || craftVyRef.current > 0) {
        craftYRef.current += craftVyRef.current * dtSec;
        craftVyRef.current -= HOP_GRAVITY * dtSec;
        if (craftYRef.current <= 0) {
          craftYRef.current = 0;
          craftVyRef.current = 0;
        }
      }

      // 5. Spawn pooled obstacles & diamond pickups
      const spawnInterval = Math.max(0.40, 1.02 - (stageRef.current - 1) * 0.095);
      spawnTimerRef.current -= dtSec;
      if (spawnTimerRef.current <= 0) {
        spawnObstacle(FAR_Z);
        spawnTimerRef.current = spawnInterval * (0.72 + Math.random() * 0.52);
      }

      pickupTimerRef.current -= dtSec;
      if (pickupTimerRef.current <= 0) {
        spawnPickup(FAR_Z);
        pickupTimerRef.current = 2.0 + Math.random() * 1.4;
      }

      // 6. Advance pooled obstacles & forgiving collision check
      const obsPool = obstaclesRef.current;
      for (let i = 0; i < obsPool.length; i++) {
        const ob = obsPool[i];
        if (!ob.active) continue;
        ob.z -= moveZ;
        if (ob.z < NEAR_CLIP_Z) {
          ob.active = false;
          continue;
        }
        if (
          !ob.hit &&
          hitInvulnSecRef.current <= 0 &&
          ob.z <= PLAYER_Z + 7 &&
          ob.z >= PLAYER_Z - 6
        ) {
          const hitX =
            Math.abs(craftXRef.current - ob.x) < ob.halfW + CRAFT_HALF_W * 0.8;
          const clearedByHop =
            ob.kind === 'hurdle' && craftYRef.current >= HURDLE_CLEAR_Y * 0.78;
          if (hitX && !clearedByHop) {
            ob.hit = true;
            hitSlowSecRef.current = HIT_SLOW_DURATION_SEC;
            hitInvulnSecRef.current = HIT_INVULN_SEC;
            threatRef.current = Math.min(
              100,
              threatRef.current + HIT_THREAT_PENALTY
            );
            if (threatRef.current >= 100) {
              enterNameEntry();
              return;
            }
          }
        }
      }

      // 7. Advance pooled diamond pickups & collect check
      const picPool = pickupsRef.current;
      for (let i = 0; i < picPool.length; i++) {
        const pic = picPool[i];
        if (!pic.active) continue;
        pic.z -= moveZ;
        if (pic.z < NEAR_CLIP_Z || pic.collected) {
          pic.active = false;
          continue;
        }
        if (pic.z <= PLAYER_Z + 9 && pic.z >= PLAYER_Z - 6) {
          const hitX = Math.abs(craftXRef.current - pic.x) < CRAFT_HALF_W + 9;
          if (hitX) {
            pic.collected = true;
            pic.active = false;
            pickupsCountRef.current += 1;
            threatRef.current = Math.max(
              0,
              threatRef.current - PICKUP_THREAT_RELIEF
            );
          }
        }
      }

      scoreRef.current = computeTotalScore();
      syncHud(false);
    };

    const stopLoop = () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };

    const tick = (nowMs: number) => {
      rafIdRef.current = null;
      if (isHiddenRef.current || isPausedRef.current) {
        return;
      }
      const rawDelta = nowMs - lastRafMsRef.current;
      lastRafMsRef.current = nowMs;

      const clampedMs =
        rawDelta > 0 ? Math.min(rawDelta, MAX_FRAME_DELTA_MS) : 0;
      frameAccumMsRef.current += clampedMs;

      // Cap simulation & rendering to ~30fps
      if (frameAccumMsRef.current >= TARGET_FRAME_INTERVAL_MS) {
        const stepMs = Math.min(frameAccumMsRef.current, MAX_FRAME_DELTA_MS);
        frameAccumMsRef.current = 0;
        stepSimulation(stepMs / 1000, nowMs);
        renderFrame();
      }

      if (!isHiddenRef.current && !isPausedRef.current) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    const startLoop = () => {
      if (isHiddenRef.current || isPausedRef.current) return;
      if (rafIdRef.current !== null) return;
      lastRafMsRef.current = performance.now();
      frameAccumMsRef.current = 0;
      rafIdRef.current = window.requestAnimationFrame(tick);
    };
    startLoopRef.current = startLoop;

    const suspendForBackground = () => {
      isHiddenRef.current = true;
      clearHoldFlags();
      stopLoop();
      openPause();
    };

    const resumeFromForeground = () => {
      isHiddenRef.current = document.visibilityState === 'hidden';
      if (isHiddenRef.current) {
        clearHoldFlags();
        stopLoop();
        openPause();
      } else if (!isPausedRef.current) {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', resumeFromForeground);
    window.addEventListener('pagehide', suspendForBackground);
    window.addEventListener('pageshow', resumeFromForeground);
    window.addEventListener('tv-app-background', suspendForBackground);
    window.addEventListener('tv-app-foreground', resumeFromForeground);
    startLoop();

    return () => {
      startLoopRef.current = () => {};
      document.removeEventListener('visibilitychange', resumeFromForeground);
      window.removeEventListener('pagehide', suspendForBackground);
      window.removeEventListener('pageshow', resumeFromForeground);
      window.removeEventListener('tv-app-background', suspendForBackground);
      window.removeEventListener('tv-app-foreground', resumeFromForeground);
      stopLoop();
      clearHoldFlags();
      releaseCanvasRef(canvasRef);
      nameInputRef.current = null;
      obstaclesRef.current = [];
      pickupsRef.current = [];
    };
  }, [
    resetRunState,
    spawnObstacle,
    spawnPickup,
    computeTotalScore,
    syncHud,
    renderFrame,
    enterNameEntry,
    clearHoldFlags,
    openPause,
  ]);

  return (
    <div className="tv-surface relative flex w-full max-w-[760px] flex-col gap-4 rounded-3xl border border-white/15 bg-[#050608]/95 p-5 text-white shadow-2xl backdrop-blur-2xl sm:p-6">
      {/* Header HUD (zero pills) */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-lg font-medium tracking-tight text-[#ECFBFF] sm:text-xl">
            Soar
          </h2>
          <span className="text-xs text-[#8DE9F8]/75 tabular-nums sm:text-sm">
            Stage {stage} · {timeLeftSec}s
          </span>
          <span className="text-xs text-white/45 tabular-nums">
            Threat {threatPct}%
          </span>
        </div>

        <div className="flex items-baseline gap-5 text-sm tabular-nums">
          <span className="text-white/60">
            Score{' '}
            <strong className="ml-1 font-medium text-[#ECFBFF]">{score}</strong>
          </span>
          <span className="text-white/60">
            Best{' '}
            <strong className="ml-1 font-medium text-[#ECFBFF]">
              {highScore}
            </strong>
            {record.highScoreName && highScore > 0 && (
              <span className="ml-1.5 text-white/50">
                · {record.highScoreName}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Canvas Arena (internal 640x360 scaled cleanly inside 16:9 box) */}
      <div
        className="relative aspect-video w-full overflow-hidden rounded-2xl border border-[#8DE9F8]/25 bg-[#050608]"
        onClick={() => {
          if (!isPausedRef.current && phaseRef.current === 'PLAYING') {
            triggerHop();
          }
        }}
      >
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="block h-full w-full"
        />

        {/* READY (Start) Screen with Full Soar Leaderboard */}
        {phase === 'READY' && (
          <div className="absolute inset-0 flex flex-col justify-between gap-3 bg-[#050608]/82 p-4 sm:flex-row sm:items-stretch sm:gap-5 sm:p-5">
            <div className="flex flex-1 flex-col justify-center gap-3">
              <div>
                <p className="font-display text-2xl font-light tracking-tight text-[#ECFBFF] sm:text-3xl">
                  Soar
                </p>
                <p className="mt-1 text-xs text-white/65 sm:text-sm">
                  Left / Right glide · OK hop low hurdles
                </p>
                <p className="mt-1 text-xs text-[#8DE9F8]/70">
                  Survive 30s stages · Diamonds push threat back
                </p>
                {lastRunSummary && (
                  <p className="mt-2 text-xs text-white/80 tabular-nums sm:text-sm">
                    {lastRunSummary}
                  </p>
                )}
              </div>

              <button
                type="button"
                tabIndex={-1}
                onClick={startRun}
                className={`min-h-[44px] w-full max-w-[200px] rounded-xl border px-5 text-sm font-medium transition-colors focus-visible:outline-none ${
                  readyFocus === 'start'
                    ? 'border-[#ECFBFF] bg-[#8DE9F8]/20 text-[#ECFBFF]'
                    : 'border-[#8DE9F8]/35 bg-white/8 text-white/85 hover:bg-[#8DE9F8]/15'
                }`}
              >
                Start
              </button>
            </div>

            <div className="flex min-h-0 w-full flex-col border-t border-[#8DE9F8]/18 pt-3 sm:w-[270px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-xs font-medium tracking-wide text-[#8DE9F8]/85 uppercase">
                  Leaderboard
                </span>
                <span className="text-xs text-white/45 tabular-nums">
                  Top {record.leaderboard.length}
                </span>
              </div>

              {record.leaderboard.length === 0 ? (
                <p className="py-4 text-xs text-white/45 sm:text-sm">
                  No scores saved yet.
                </p>
              ) : (
                <ol className="no-scrollbar flex-1 divide-y divide-white/8 overflow-y-auto pr-1">
                  {record.leaderboard.map((entry, idx) => (
                    <li
                      key={`${entry.playedAt}-${idx}`}
                      className="flex items-center justify-between gap-3 py-1.5 text-xs tabular-nums sm:text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`w-5 shrink-0 text-right ${
                            idx === 0
                              ? 'font-semibold text-[#ECFBFF]'
                              : 'text-white/45'
                          }`}
                        >
                          {idx + 1}.
                        </span>
                        <span
                          className={`truncate ${
                            idx === 0
                              ? 'font-medium text-[#ECFBFF]'
                              : 'text-white/80'
                          }`}
                        >
                          {entry.name}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 font-medium ${
                          idx === 0 ? 'text-[#ECFBFF]' : 'text-white/70'
                        }`}
                      >
                        {entry.score}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}

        {/* NAME_ENTRY Screen (TV-safe end-of-run prompt with Skip) */}
        {phase === 'NAME_ENTRY' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3.5 overflow-y-auto bg-[#050608]/88 px-5 py-4">
            <div className="text-center">
              <p className="font-display text-xl font-light tracking-tight text-[#ECFBFF] sm:text-2xl">
                Caught · <span className="tabular-nums">{score}</span>
              </p>
              <p className="mt-0.5 text-xs text-white/65 sm:text-sm">
                {isNewTopPending && score > 0
                  ? 'New #1 score! Pick or enter a name to save.'
                  : 'Enter a name, quick-select one, or skip.'}
              </p>
            </div>

            {recentNames.length > 0 && (
              <div className="flex max-w-full flex-wrap items-center justify-center gap-2">
                {recentNames.map((name, idx) => {
                  const isFocused =
                    nameFocus.kind === 'quick' && nameFocus.index === idx;
                  return (
                    <button
                      key={name}
                      type="button"
                      tabIndex={-1}
                      onFocus={() => setNameFocus({ kind: 'quick', index: idx })}
                      onClick={() => commitScoreWithName(name)}
                      className={`min-h-[44px] rounded-xl border px-4 text-xs font-medium transition-colors sm:text-sm ${
                        isFocused
                          ? 'border-[#ECFBFF] bg-[#8DE9F8]/24 text-[#ECFBFF]'
                          : 'border-[#8DE9F8]/25 bg-white/8 text-white/85 hover:bg-[#8DE9F8]/16'
                      }`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            )}

            <form
              className="flex w-full max-w-md flex-wrap items-center justify-center gap-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                const inputEl = nameInputRef.current;
                if (inputEl?.dataset.tvActivating === 'true') {
                  return;
                }
                commitScoreWithName(playerNameRef.current);
              }}
            >
              <input
                ref={nameInputRef}
                type="text"
                maxLength={MAX_PLAYER_NAME_LENGTH}
                value={playerName}
                readOnly={shouldUseReadOnlyNavigationGuard()}
                placeholder="Enter name"
                aria-label="Player name for leaderboard"
                onPointerDown={(e) =>
                  unlockTextInputOnPointerDown(e.currentTarget)
                }
                onFocus={() => setNameFocus({ kind: 'input' })}
                onChange={(e) => {
                  playerNameRef.current = e.target.value;
                  setPlayerName(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    if (
                      e.repeat ||
                      e.currentTarget.dataset.tvActivating === 'true' ||
                      !isActivelyEditingTextElement(e.currentTarget)
                    ) {
                      return;
                    }
                    const trimmed = e.currentTarget.value.trim();
                    if (trimmed.length > 0) {
                      commitScoreWithName(trimmed);
                    } else {
                      armTextInputBorderOnly(e.currentTarget);
                      e.currentTarget.blur();
                      setNameFocus({ kind: 'save' });
                    }
                  }
                }}
                className={`min-h-[44px] min-w-[160px] flex-1 rounded-xl border bg-white/8 px-3.5 text-sm text-white placeholder-white/40 focus:outline-none ${
                  nameFocus.kind === 'input'
                    ? 'border-[#ECFBFF] ring-1 ring-[#8DE9F8]/45'
                    : 'border-[#8DE9F8]/25'
                }`}
              />
              <button
                type="submit"
                tabIndex={-1}
                onFocus={() => setNameFocus({ kind: 'save' })}
                className={`min-h-[44px] rounded-xl border px-5 text-sm font-medium transition-colors ${
                  nameFocus.kind === 'save'
                    ? 'border-[#ECFBFF] bg-[#8DE9F8]/24 text-[#ECFBFF]'
                    : 'border-[#8DE9F8]/35 bg-white/12 text-white/85 hover:bg-[#8DE9F8]/20'
                }`}
              >
                Save
              </button>
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => setNameFocus({ kind: 'skip' })}
                onClick={skipScoreRecording}
                className={`min-h-[44px] rounded-xl border px-4 text-sm font-medium transition-colors ${
                  nameFocus.kind === 'skip'
                    ? 'border-[#ECFBFF] bg-white/18 text-white'
                    : 'border-white/15 bg-transparent text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                Skip
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Footer controls */}
      <div className="flex items-center justify-between gap-4 text-xs text-white/55 sm:text-sm">
        <span>
          {phase === 'PLAYING'
            ? 'Left / Right glide · OK hop'
            : phase === 'NAME_ENTRY'
            ? 'D-pad choose · OK select · Skip leaves leaderboard unchanged'
            : 'OK start · Back to Arcade'}
        </span>
        <button
          type="button"
          tabIndex={-1}
          onClick={exitGame}
          className={`inline-flex min-h-[44px] items-center rounded-xl border px-4 text-xs font-medium transition-colors sm:text-sm ${
            phase === 'READY' && readyFocus === 'back'
              ? 'border-[#ECFBFF] bg-[#8DE9F8]/18 text-[#ECFBFF]'
              : 'border-transparent text-white/75 hover:bg-white/10 hover:text-white'
          }`}
        >
          Back
        </button>
      </div>
      {isPaused && (
        <ArcadePauseOverlay
          title="Soar"
          options={PAUSE_OPTIONS}
          focusedIndex={pauseFocus}
          onFocusIndex={(idx) => {
            pauseFocusRef.current = idx;
            setPauseFocus(idx);
          }}
          onSelect={handlePauseSelect}
        />
      )}
    </div>
  );
});

SoarArcadeOverlay.displayName = 'SoarArcadeOverlay';
