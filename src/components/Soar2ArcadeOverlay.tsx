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
  { id: 'restart', label: 'Restart' },
  { id: 'exit', label: 'Exit' },
];

export type Soar2Direction = 'up' | 'down' | 'left' | 'right';
type GamePhase = 'READY' | 'PLAYING' | 'NAME_ENTRY';
type ObstacleKind = 'rim_block' | 'spike' | 'gap_gate' | 'sweep_spike';
type PickupKind = 'coin' | 'boost_gate';

type NameEntryFocus =
  | { kind: 'quick'; index: number }
  | { kind: 'input' }
  | { kind: 'save' }
  | { kind: 'skip' };

export interface Soar2ArcadeHandle {
  handleDirection: (dir: Soar2Direction) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface Soar2ArcadeOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

interface ObstacleSlot {
  active: boolean;
  kind: ObstacleKind;
  z: number;
  angle: number; // center angle (rad) — for gap_gate, center of the OPEN safe gap
  arcSpan: number; // angular width (rad) — for gap_gate, width of the OPEN safe gap
  innerR: number; // normalized inner radius (0..1)
  rotSpeed: number; // rad/s (sweep_spike only)
  hit: boolean;
}

interface PickupSlot {
  active: boolean;
  kind: PickupKind;
  z: number;
  angle: number;
  radius: number; // normalized radial distance from tunnel center (0..1)
  arcSpan: number; // boost_gate angular width
  collected: boolean;
}

interface DrawItem {
  kind: 'ring' | 'obstacle' | 'pickup';
  z: number;
  index: number;
}

// Internal 16:9 canvas resolution & perspective constants
const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 360;
const CX = CANVAS_WIDTH / 2;
const CY = 166; // leaves clean room below for the bottom threat bar
const FOV = 315;
const Z_OFFSET = 1.35;
const PLAYER_Z = 1.8;
const FAR_Z = 16.0;
const NEAR_Z = 0.25;
const RING_COUNT = 9; // lighter, cleaner spacing for the tunnel rings
const RING_SPACING = (FAR_Z - NEAR_Z) / (RING_COUNT - 1);

// Cap to ~30fps with delta-time clamping
const TARGET_FRAME_INTERVAL_MS = 1000 / 30;
const MAX_FRAME_DELTA_MS = 100;

// Fixed pools (max ~8 active obstacles, max ~6 active pickups)
const OBSTACLE_POOL_SIZE = 8;
const PICKUP_POOL_SIZE = 6;
const MAX_DRAW_ITEMS = RING_COUNT + OBSTACLE_POOL_SIZE + PICKUP_POOL_SIZE;

// Player physics in fixed tunnel polar space (radius 1.0 = tunnel rim)
// Holding Left orbits continuously clockwise (bottom -> left -> ceiling -> right -> bottom).
// Holding Right orbits continuously counter-clockwise.
const PLAYER_BASE_R = 0.84;
const PLAYER_HIT_RADIUS = 0.08; // slightly smaller than visible glider for fairness
const CRAFT_SCALE = 0.62; // scales Soar 1's 92px gull-wing cleanly inside tunnel radius
const STEER_ACCEL = 6.2; // angular rad/s^2
const STEER_MAX_SPEED = 2.45; // angular rad/s (~2.56s full 360° orbit)
const STEER_DAMPING = 7.0;
const STEER_TAP_IMPULSE = 0.95;
const HW_HOLD_SAFETY_MS = 560;
const LEFT_STICK_DEADZONE = 0.18;
const GUIDE_RAIL_COUNT = 8;

// Short radial inward hop physics matching Soar 1 airtime (~0.72s)
const HOP_VELOCITY = 2.45;
const HOP_GRAVITY = 6.85;
const MAX_HOP_SHADOW_H = 0.52;

// Stage & threat bar constants (Soar 1 feel)
const STAGE_DURATION_SEC = 30;
const CLEAN_STAGE_THREAT_FILL = 90; // clean run clears right before 100%
const BASE_FORWARD_SPEED = 4.6;
const SPEED_PER_STAGE = 0.72;
const MAX_FORWARD_SPEED = 11.4;
const HIT_SLOW_MULT = 0.56;
const HIT_SLOW_DURATION_SEC = 0.6;
const HIT_INVULN_SEC = 0.9;
const HIT_THREAT_PENALTY = 26;
const PICKUP_THREAT_RELIEF = 8;
const BOOST_THREAT_RELIEF = 5;
const BOOST_DURATION_SEC = 1.25;
const BOOST_SPEED_MULT = 1.32;
const MAX_SHAKE_PX = 5;
const SHAKE_DURATION_SEC = 0.28;
const STAGE_BANNER_SEC = 1.8;

// Scoring: stages cleared + distance flown + pickups + clean-flying combo bonus
const STAGE_CLEAR_SCORE = 100;
const COIN_SCORE = 25;
const BOOST_SCORE = 50;
const COMBO_BONUS_STEP = 5;
const COMBO_BONUS_MAX_STACK = 6;

// Solid opaque base + bright neon rim palette (zero shadowBlur / filters / alpha fills)
const BG_COLOR = '#050608';
const PLAYER_RIM = '#ECFBFF';
const LANE_CENTER_TICK_COLOR = '#78EEFF';
const RIM_BLOCK_COLOR = '#FF5D8F';
const SPIKE_COLOR = '#FF8A4C';
const GAP_GATE_COLOR = '#FFD166';
const GAP_SAFE_MARK_COLOR = '#4DFFB8';
const SWEEP_SPIKE_COLOR = '#D97DFF';
const COIN_COLOR = '#4DFFB8';
const BOOST_COLOR = '#8EFBFF';
const THREAT_OK = '#3EE8FF';
const THREAT_WARN = '#FFD166';
const THREAT_DANGER = '#FF5D8F';

// Precomputed discrete ring color steps (far -> near) so zero string allocations per frame
const RING_COLORS: readonly string[] = [
  '#0C2530',
  '#103443',
  '#164659',
  '#1D5A70',
  '#25708A',
  '#2E89A6',
  '#3AA5C4',
  '#4BC2E0',
  '#67DCF2',
  '#94EEFF',
];

const TAU = Math.PI * 2;

function normalizeAngle(a: number): number {
  let r = a % TAU;
  if (r < -Math.PI) r += TAU;
  if (r > Math.PI) r -= TAU;
  return r;
}

function absAngleDiff(a: number, b: number): number {
  return Math.abs(normalizeAngle(a - b));
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function createObstaclePool(): ObstacleSlot[] {
  const pool: ObstacleSlot[] = [];
  for (let i = 0; i < OBSTACLE_POOL_SIZE; i++) {
    pool.push({
      active: false,
      kind: 'rim_block',
      z: FAR_Z,
      angle: 0,
      arcSpan: 1.0,
      innerR: 0.65,
      rotSpeed: 0,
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
      kind: 'coin',
      z: FAR_Z,
      angle: 0,
      radius: 0.72,
      arcSpan: 0.78,
      collected: false,
    });
  }
  return pool;
}

function createDrawItems(): DrawItem[] {
  const items: DrawItem[] = [];
  for (let i = 0; i < MAX_DRAW_ITEMS; i++) {
    items.push({ kind: 'ring', z: FAR_Z, index: 0 });
  }
  return items;
}

function readLeftStickInput(): { x: number; y: number } {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return { x: 0, y: 0 };
  }
  try {
    const pads = navigator.getGamepads();
    if (!pads) return { x: 0, y: 0 };
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad || !pad.connected || pad.axes.length < 2) continue;
      const ax =
        typeof pad.axes[0] === 'number' && Number.isFinite(pad.axes[0])
          ? pad.axes[0]
          : 0;
      const ay =
        typeof pad.axes[1] === 'number' && Number.isFinite(pad.axes[1])
          ? pad.axes[1]
          : 0;
      if (Math.abs(ax) >= LEFT_STICK_DEADZONE || Math.abs(ay) >= LEFT_STICK_DEADZONE) {
        return {
          x: Math.abs(ax) >= LEFT_STICK_DEADZONE ? ax : 0,
          y: Math.abs(ay) >= LEFT_STICK_DEADZONE ? ay : 0,
        };
      }
    }
  } catch {
    // Ignore sandboxed Gamepad API errors
  }
  return { x: 0, y: 0 };
}

function mapDirectionKey(e: KeyboardEvent): Soar2Direction | null {
  if (
    e.key === 'ArrowLeft' ||
    e.key === 'Left' ||
    e.key === 'DPadLeft' ||
    e.code === 'ArrowLeft' ||
    e.key === 'a' ||
    e.key === 'A' ||
    e.keyCode === 37 ||
    e.keyCode === 21
  ) {
    return 'left';
  }
  if (
    e.key === 'ArrowRight' ||
    e.key === 'Right' ||
    e.key === 'DPadRight' ||
    e.code === 'ArrowRight' ||
    e.key === 'd' ||
    e.key === 'D' ||
    e.keyCode === 39 ||
    e.keyCode === 22
  ) {
    return 'right';
  }
  if (
    e.key === 'ArrowUp' ||
    e.key === 'Up' ||
    e.key === 'DPadUp' ||
    e.code === 'ArrowUp' ||
    e.key === 'w' ||
    e.key === 'W' ||
    e.keyCode === 38 ||
    e.keyCode === 19
  ) {
    return 'up';
  }
  if (
    e.key === 'ArrowDown' ||
    e.key === 'Down' ||
    e.key === 'DPadDown' ||
    e.code === 'ArrowDown' ||
    e.key === 's' ||
    e.key === 'S' ||
    e.keyCode === 40 ||
    e.keyCode === 20
  ) {
    return 'down';
  }
  return null;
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

/**
 * Checks if player position (pR, pAngle) collides with a single inward-pointing
 * triangle spike centered at `spikeAngle` with base span `arcSpan` and tip radius `tipR`.
 */
function hitsInwardSpike(
  pR: number,
  pAngle: number,
  spikeAngle: number,
  arcSpan: number,
  tipR: number
): boolean {
  const effectiveTip = Math.max(0, tipR + 0.04);
  if (pR + PLAYER_HIT_RADIUS < effectiveTip) return false;
  const t = clamp((pR - effectiveTip) / Math.max(0.1, 1.0 - effectiveTip), 0, 1);
  const halfAllowed = arcSpan * 0.44 * t + PLAYER_HIT_RADIUS / Math.max(0.28, pR);
  return absAngleDiff(pAngle, spikeAngle) <= halfAllowed;
}

export const Soar2ArcadeOverlay = forwardRef<
  Soar2ArcadeHandle,
  Soar2ArcadeOverlayProps
>(({ onBackToArcade, onScoreSaved }, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  // Lightweight React state synced only when HUD numbers, phase, or leaderboard change
  const [phase, setPhase] = useState<GamePhase>('READY');
  const [stage, setStage] = useState<number>(1);
  const [timeLeftSec, setTimeLeftSec] = useState<number>(STAGE_DURATION_SEC);
  const [score, setScore] = useState<number>(0);
  const [combo, setCombo] = useState<number>(0);
  const [threatPct, setThreatPct] = useState<number>(0);
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord('soar2')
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

  // Refs mirroring React state so rAF loop & imperative handlers read zero stale closures
  const phaseRef = useRef<GamePhase>('READY');
  phaseRef.current = phase;
  const isPausedRef = useRef<boolean>(false);
  isPausedRef.current = isPaused;
  const pauseFocusRef = useRef<number>(0);
  pauseFocusRef.current = pauseFocus;
  const readyFocusRef = useRef<'start' | 'back'>('start');
  readyFocusRef.current = readyFocus;
  const recentNamesRef = useRef(recentNames);
  recentNamesRef.current = recentNames;
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;
  const nameFocusRef = useRef(nameFocus);
  nameFocusRef.current = nameFocus;

  // Pure mutable game state (zero per-frame React state churn)
  const worldDistRef = useRef<number>(0);
  const stageRef = useRef<number>(1);
  const stagesClearedRef = useRef<number>(0);
  const stageElapsedRef = useRef<number>(0);
  const pickupsCountRef = useRef<number>(0);
  const pickupScoreRef = useRef<number>(0);
  const scoreRef = useRef<number>(0);
  const comboRef = useRef<number>(0);
  const threatRef = useRef<number>(0);
  const playerAngleRef = useRef<number>(Math.PI / 2); // fixed tunnel angle; PI/2 = bottom
  const steerVelRef = useRef<number>(0); // signed angular velocity in screen terms: <0 clockwise (Left), >0 CCW (Right)
  const hopYRef = useRef<number>(0); // inward radial lift off the rim (0..~0.44)
  const hopVyRef = useRef<number>(0);
  const invulnTimerRef = useRef<number>(0);
  const slowTimerRef = useRef<number>(0);
  const boostTimerRef = useRef<number>(0);
  const shakeTimerRef = useRef<number>(0);
  const stageBannerTimerRef = useRef<number>(0);
  const stageBannerTextRef = useRef<string>('');
  const ringScrollRef = useRef<number>(0);
  const spawnObsCooldownRef = useRef<number>(1.3);
  const spawnPickCooldownRef = useRef<number>(1.7);
  const lastFrameTimeRef = useRef<number>(0);
  const lastDrawTimeRef = useRef<number>(0);
  const lastFrameHudTickRef = useRef({
    stage: 1,
    timeLeftSec: STAGE_DURATION_SEC,
    score: 0,
    combo: 0,
    threatPct: 0,
  });

  // Pre-allocated object pools & reusable bend scratch object (zero per-frame allocations)
  const obstaclesRef = useRef<ObstacleSlot[]>(createObstaclePool());
  const pickupsRef = useRef<PickupSlot[]>(createPickupPool());
  const drawItemsRef = useRef<DrawItem[]>(createDrawItems());
  const bendScratchRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  // Input hold state (keyboard + native TV/gamepad D-pad with safety timeout)
  const kbHoldRef = useRef({ left: false, right: false });
  const hwHoldRef = useRef({
    leftUntil: 0,
    rightUntil: 0,
  });

  const startLoopRef = useRef<() => void>(() => {});
  const stopLoopRef = useRef<() => void>(() => {});

  const clearInputHolds = useCallback(() => {
    kbHoldRef.current.left = false;
    kbHoldRef.current.right = false;
    hwHoldRef.current.leftUntil = 0;
    hwHoldRef.current.rightUntil = 0;
  }, []);

  const computeTotalScore = useCallback((): number => {
    const distanceBonus = Math.floor(worldDistRef.current * 1.6);
    return (
      stagesClearedRef.current * STAGE_CLEAR_SCORE +
      distanceBonus +
      pickupScoreRef.current
    );
  }, []);

  const syncHud = useCallback(
    (force: boolean = false) => {
      const nextStage = stageRef.current;
      const nextTimeLeft = Math.max(
        0,
        Math.ceil(STAGE_DURATION_SEC - stageElapsedRef.current)
      );
      const nextScore = computeTotalScore();
      scoreRef.current = nextScore;
      const nextCombo = comboRef.current;
      const nextThreat = Math.max(0, Math.min(100, Math.round(threatRef.current)));
      const prev = lastFrameHudTickRef.current;
      if (force || prev.stage !== nextStage) {
        prev.stage = nextStage;
        setStage(nextStage);
      }
      if (force || prev.timeLeftSec !== nextTimeLeft) {
        prev.timeLeftSec = nextTimeLeft;
        setTimeLeftSec(nextTimeLeft);
      }
      if (force || prev.score !== nextScore) {
        prev.score = nextScore;
        setScore(nextScore);
      }
      if (force || prev.combo !== nextCombo) {
        prev.combo = nextCombo;
        setCombo(nextCombo);
      }
      if (force || prev.threatPct !== nextThreat) {
        prev.threatPct = nextThreat;
        setThreatPct(nextThreat);
      }
    },
    [computeTotalScore]
  );

  // Gentler smooth curve anchored at player depth so lane alignment reads clearly all 360° around
  const writeBendOffset = useCallback(
    (z: number, worldDist: number, stg: number): { dx: number; dy: number } => {
      const out = bendScratchRef.current;
      const rel = z > PLAYER_Z ? z - PLAYER_Z : 0;
      if (rel <= 0) {
        out.dx = 0;
        out.dy = 0;
        return out;
      }
      const amp = Math.min(20, 7.2 + (stg - 1) * 1.9);
      const curveX = Math.sin(worldDist * 0.13);
      const curveY = Math.cos(worldDist * 0.095) * 0.58;
      const factor = rel * rel * 0.04;
      out.dx = clamp(curveX * amp * factor * 0.24, -64, 64);
      out.dy = clamp(curveY * amp * factor * 0.24, -36, 36);
      return out;
    },
    []
  );

  const spawnObstacle = useCallback((stg: number) => {
    const pool = obstaclesRef.current;
    let slot: ObstacleSlot | null = null;
    for (let i = 0; i < OBSTACLE_POOL_SIZE; i++) {
      if (!pool[i].active) {
        slot = pool[i];
        break;
      }
    }
    if (!slot) return;

    const roll = Math.random();
    let kind: ObstacleKind;
    if (stg === 1) {
      kind = roll < 0.46 ? 'rim_block' : roll < 0.78 ? 'spike' : 'gap_gate';
    } else if (roll < 0.32) {
      kind = 'rim_block';
    } else if (roll < 0.58) {
      kind = 'spike';
    } else if (roll < 0.78) {
      kind = 'gap_gate';
    } else {
      kind = 'sweep_spike';
    }

    slot.active = true;
    slot.kind = kind;
    slot.z = FAR_Z;
    slot.angle = Math.random() * TAU - Math.PI;
    slot.hit = false;

    if (kind === 'rim_block') {
      // Hoppable low barrier arc on the rim (can orbit around OR jump radially inward over)
      slot.arcSpan = Math.min(1.28, 0.92 + Math.random() * 0.24 + (stg - 1) * 0.03);
      slot.innerR = Math.max(0.62, 0.68 - (stg - 1) * 0.01);
      slot.rotSpeed = 0;
    } else if (kind === 'spike') {
      slot.arcSpan = 0.48;
      slot.innerR = Math.max(0.22, 0.34 - (stg - 1) * 0.012);
      slot.rotSpeed = 0;
    } else if (kind === 'gap_gate') {
      slot.arcSpan = Math.max(1.28, 1.88 - (stg - 1) * 0.07);
      slot.innerR = 0.26;
      slot.rotSpeed = 0;
    } else {
      slot.arcSpan = 0.42;
      slot.innerR = 0.28;
      const baseSpeed = Math.min(0.84, 0.44 + (stg - 1) * 0.05);
      slot.rotSpeed = Math.random() < 0.5 ? baseSpeed : -baseSpeed;
    }
  }, []);

  const spawnPickup = useCallback((stg: number) => {
    const pool = pickupsRef.current;
    let slot: PickupSlot | null = null;
    for (let i = 0; i < PICKUP_POOL_SIZE; i++) {
      if (!pool[i].active) {
        slot = pool[i];
        break;
      }
    }
    if (!slot) return;

    const isBoost = stg >= 1 && Math.random() < 0.22;
    let chosenAngle = Math.random() * TAU - Math.PI;
    const obsPool = obstaclesRef.current;
    for (let i = 0; i < OBSTACLE_POOL_SIZE; i++) {
      const obs = obsPool[i];
      if (!obs.active || Math.abs(obs.z - FAR_Z) > 3.2) continue;
      if (obs.kind === 'gap_gate') {
        chosenAngle = obs.angle;
      } else {
        chosenAngle = normalizeAngle(obs.angle + Math.PI);
      }
      break;
    }

    slot.active = true;
    slot.kind = isBoost ? 'boost_gate' : 'coin';
    slot.z = FAR_Z;
    slot.angle = chosenAngle;
    slot.radius = isBoost ? 0.72 : Math.random() < 0.7 ? 0.8 : 0.56;
    slot.arcSpan = 0.78;
    slot.collected = false;
  }, []);

  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const wDist = worldDistRef.current;
    const stg = stageRef.current;
    const pAngle = playerAngleRef.current;

    // Clamped screen shake on obstacle hit
    let shakeX = 0;
    let shakeY = 0;
    if (shakeTimerRef.current > 0) {
      const ratio = shakeTimerRef.current / SHAKE_DURATION_SEC;
      const amp = MAX_SHAKE_PX * ratio;
      shakeX = (Math.random() * 2 - 1) * amp;
      shakeY = (Math.random() * 2 - 1) * amp;
    }

    // 1. Clear solid dark background (zero blur/gradients/shadowBlur)
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // 2. Fixed longitudinal tunnel guide rails (tunnel orientation never rolls)
    const farBend = writeBendOffset(FAR_Z, wDist, stg);
    const farDx = farBend.dx;
    const farDy = farBend.dy;
    const farScale = FOV / (FAR_Z + Z_OFFSET);
    const nearBend = writeBendOffset(NEAR_Z, wDist, stg);
    const nearDx = nearBend.dx;
    const nearDy = nearBend.dy;
    const nearScale = FOV / (NEAR_Z + Z_OFFSET);

    ctx.strokeStyle = '#123644';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let g = 0; g < GUIDE_RAIL_COUNT; g++) {
      const ang = g * (TAU / GUIDE_RAIL_COUNT);
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      ctx.moveTo(CX + farDx + cosA * farScale, CY + farDy + sinA * farScale);
      ctx.lineTo(CX + nearDx + cosA * nearScale, CY + nearDy + sinA * nearScale);
    }
    ctx.stroke();

    // 3. Gather rings + active obstacles + active pickups into pre-allocated array
    const drawItems = drawItemsRef.current;
    let count = 0;

    const scrollMod = ringScrollRef.current % RING_SPACING;
    for (let i = 0; i < RING_COUNT; i++) {
      const z = FAR_Z - i * RING_SPACING - scrollMod;
      if (z < NEAR_Z || z > FAR_Z) continue;
      const item = drawItems[count++];
      item.kind = 'ring';
      item.z = z;
      item.index = i;
    }

    const obsPool = obstaclesRef.current;
    for (let i = 0; i < OBSTACLE_POOL_SIZE; i++) {
      const obs = obsPool[i];
      if (!obs.active || obs.z < NEAR_Z || obs.z > FAR_Z) continue;
      const item = drawItems[count++];
      item.kind = 'obstacle';
      item.z = obs.z;
      item.index = i;
    }

    const pickPool = pickupsRef.current;
    for (let i = 0; i < PICKUP_POOL_SIZE; i++) {
      const pick = pickPool[i];
      if (!pick.active || pick.collected || pick.z < NEAR_Z || pick.z > FAR_Z) {
        continue;
      }
      const item = drawItems[count++];
      item.kind = 'pickup';
      item.z = pick.z;
      item.index = i;
    }

    // Insertion sort descending (far -> near) with zero allocations
    for (let i = 1; i < count; i++) {
      const keyKind = drawItems[i].kind;
      const keyZ = drawItems[i].z;
      const keyIndex = drawItems[i].index;
      let j = i - 1;
      while (j >= 0 && drawItems[j].z < keyZ) {
        drawItems[j + 1].kind = drawItems[j].kind;
        drawItems[j + 1].z = drawItems[j].z;
        drawItems[j + 1].index = drawItems[j].index;
        j--;
      }
      drawItems[j + 1].kind = keyKind;
      drawItems[j + 1].z = keyZ;
      drawItems[j + 1].index = keyIndex;
    }

    // 5. Render far-to-near in fixed tunnel coordinates so solid #050608 obstacles occlude rings behind them
    for (let i = 0; i < count; i++) {
      const item = drawItems[i];
      const z = item.z;
      const scale = FOV / (z + Z_OFFSET);
      const bend = writeBendOffset(z, wDist, stg);
      const cx = CX + bend.dx;
      const cy = CY + bend.dy;
      const depthT = clamp(1 - (z - NEAR_Z) / (FAR_Z - NEAR_Z), 0, 1);

      if (item.kind === 'ring') {
        const colorIdx = Math.min(
          RING_COLORS.length - 1,
          Math.floor(depthT * RING_COLORS.length)
        );
        ctx.strokeStyle = RING_COLORS[colorIdx];
        ctx.lineWidth = depthT > 0.65 ? 2 : 1;
        ctx.beginPath();
        ctx.arc(cx, cy, scale, 0, TAU);
        ctx.stroke();
      } else if (item.kind === 'obstacle') {
        const obs = obsPool[item.index];
        const rimW = depthT > 0.45 ? 2 : 1;

        if (obs.kind === 'rim_block') {
          const a0 = obs.angle - obs.arcSpan * 0.5;
          const a1 = obs.angle + obs.arcSpan * 0.5;
          const outerR = scale * 1.03;
          const innerR = scale * obs.innerR;
          const midR = (outerR + innerR) * 0.5;
          ctx.fillStyle = BG_COLOR;
          ctx.strokeStyle = obs.hit ? '#FFFFFF' : RIM_BLOCK_COLOR;
          ctx.lineWidth = rimW;
          ctx.beginPath();
          ctx.arc(cx, cy, outerR, a0, a1, false);
          ctx.arc(cx, cy, innerR, a1, a0, true);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Midline stripe signals low rim barrier is hoppable with Up / OK
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(cx, cy, midR, a0, a1, false);
          ctx.stroke();
        } else if (obs.kind === 'spike') {
          const aL = obs.angle - obs.arcSpan * 0.5;
          const aR = obs.angle + obs.arcSpan * 0.5;
          const outerR = scale * 1.02;
          const tipR = scale * obs.innerR;
          ctx.fillStyle = BG_COLOR;
          ctx.strokeStyle = obs.hit ? '#FFFFFF' : SPIKE_COLOR;
          ctx.lineWidth = rimW;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(aL) * outerR, cy + Math.sin(aL) * outerR);
          ctx.lineTo(
            cx + Math.cos(obs.angle) * tipR,
            cy + Math.sin(obs.angle) * tipR
          );
          ctx.lineTo(cx + Math.cos(aR) * outerR, cy + Math.sin(aR) * outerR);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (obs.kind === 'gap_gate') {
          const gapStart = obs.angle - obs.arcSpan * 0.5;
          const gapEnd = obs.angle + obs.arcSpan * 0.5;
          const outerR = scale * 1.04;
          const innerR = scale * obs.innerR;
          ctx.fillStyle = BG_COLOR;
          ctx.strokeStyle = obs.hit ? '#FFFFFF' : GAP_GATE_COLOR;
          ctx.lineWidth = rimW;
          ctx.beginPath();
          ctx.arc(cx, cy, outerR, gapEnd, gapStart + TAU, false);
          ctx.arc(cx, cy, innerR, gapStart + TAU, gapEnd, true);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Bright safe-gap rim indicator line along the open rim
          ctx.strokeStyle = GAP_SAFE_MARK_COLOR;
          ctx.lineWidth = rimW + 1;
          ctx.beginPath();
          ctx.arc(cx, cy, scale * 1.01, gapStart, gapEnd, false);
          ctx.stroke();
        } else {
          // sweep_spike: two opposite inward-pointing triangles rotating slowly
          const outerR = scale * 1.02;
          const tipR = scale * obs.innerR;
          ctx.fillStyle = BG_COLOR;
          ctx.strokeStyle = obs.hit ? '#FFFFFF' : SWEEP_SPIKE_COLOR;
          ctx.lineWidth = rimW;
          for (let s = 0; s < 2; s++) {
            const ang = obs.angle + s * Math.PI;
            const aL = ang - obs.arcSpan * 0.5;
            const aR = ang + obs.arcSpan * 0.5;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(aL) * outerR, cy + Math.sin(aL) * outerR);
            ctx.lineTo(cx + Math.cos(ang) * tipR, cy + Math.sin(ang) * tipR);
            ctx.lineTo(cx + Math.cos(aR) * outerR, cy + Math.sin(aR) * outerR);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        }
      } else {
        const pick = pickPool[item.index];
        if (pick.kind === 'coin') {
          const pr = scale * pick.radius;
          const x = cx + Math.cos(pick.angle) * pr;
          const y = cy + Math.sin(pick.angle) * pr;
          const sz = Math.max(3, scale * 0.115);
          ctx.fillStyle = BG_COLOR;
          ctx.strokeStyle = COIN_COLOR;
          ctx.lineWidth = depthT > 0.45 ? 2 : 1.5;
          ctx.beginPath();
          ctx.moveTo(x, y - sz);
          ctx.lineTo(x + sz, y);
          ctx.lineTo(x, y + sz);
          ctx.lineTo(x - sz, y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          const a0 = pick.angle - pick.arcSpan * 0.5;
          const a1 = pick.angle + pick.arcSpan * 0.5;
          const rIn = scale * 0.44;
          const rOut = scale * 0.94;
          ctx.strokeStyle = BOOST_COLOR;
          ctx.lineWidth = depthT > 0.5 ? 2.5 : 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, rIn, a0, a1, false);
          ctx.moveTo(cx + Math.cos(a0) * rOut, cy + Math.sin(a0) * rOut);
          ctx.arc(cx, cy, rOut, a0, a1, false);
          ctx.stroke();
        }
      }
    }

    // 6. Wall-hugging rim shadow arc + orbiting Soar 1 gull-wing glider (no trail)
    const pScale = FOV / (PLAYER_Z + Z_OFFSET);
    const flashHide =
      invulnTimerRef.current > 0 &&
      Math.floor(invulnTimerRef.current * 14) % 2 === 1;

    if (!flashHide) {
      // Brightened shadow arc directly beneath the glider on the circular rim
      const shadowHalfAng = Math.max(
        0.09,
        0.24 * (1 - hopYRef.current / MAX_HOP_SHADOW_H)
      );
      ctx.strokeStyle =
        boostTimerRef.current > 0 ? BOOST_COLOR : LANE_CENTER_TICK_COLOR;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(
        CX,
        CY,
        pScale * 0.985,
        pAngle - shadowHalfAng,
        pAngle + shadowHalfAng,
        false
      );
      ctx.stroke();

      // Tiny leading-edge orbit direction arrow on the rim when actively turning
      // (keeps clockwise vs. counter-clockwise motion unmistakable on the ceiling)
      const sv = steerVelRef.current;
      if (Math.abs(sv) > 0.22) {
        const dirSign = sv < 0 ? 1 : -1; // clockwise increases angle (+1)
        const arrowAng = pAngle + dirSign * (shadowHalfAng + 0.08);
        const ax = CX + Math.cos(arrowAng) * pScale * 0.985;
        const ay = CY + Math.sin(arrowAng) * pScale * 0.985;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(arrowAng - Math.PI / 2);
        ctx.strokeStyle = LANE_CENTER_TICK_COLOR;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        const tipX = -dirSign * 5;
        const baseX = dirSign * 2;
        ctx.moveTo(baseX, -3.5);
        ctx.lineTo(tipX, 0);
        ctx.lineTo(baseX, 3.5);
        ctx.stroke();
        ctx.restore();
      }

      // Single-stroke gull-wing glider silhouette tangent to the wall at `pAngle`
      const craftR = (PLAYER_BASE_R - hopYRef.current) * pScale;
      const craftX = CX + Math.cos(pAngle) * craftR;
      const craftY = CY + Math.sin(pAngle) * craftR;
      const bank = clamp((sv / STEER_MAX_SPEED) * 0.36, -0.36, 0.36);

      ctx.save();
      ctx.translate(craftX, craftY);
      ctx.rotate(pAngle - Math.PI / 2 + bank);
      ctx.scale(CRAFT_SCALE, CRAFT_SCALE);
      ctx.lineWidth = 2.2 / CRAFT_SCALE;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = boostTimerRef.current > 0 ? BOOST_COLOR : PLAYER_RIM;
      ctx.beginPath();
      ctx.moveTo(-46, 6);
      ctx.quadraticCurveTo(-28, -5, -10, -3);
      ctx.lineTo(0, 10);
      ctx.lineTo(10, -3);
      ctx.quadraticCurveTo(28, -5, 46, 6);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Stage clear banner on canvas
    if (stageBannerTimerRef.current > 0 && stageBannerTextRef.current) {
      const text = stageBannerTextRef.current;
      ctx.fillStyle = BG_COLOR;
      ctx.strokeStyle = COIN_COLOR;
      ctx.lineWidth = 2;
      ctx.fillRect(CX - 110, 26, 220, 34);
      ctx.strokeRect(CX - 110, 26, 220, 34);
      ctx.fillStyle = PLAYER_RIM;
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, CX, 43);
    }

    ctx.restore();

    // 8. Bottom threat/pursuit progress bar (crisp flat neon fill, zero filters)
    const barX = 24;
    const barY = CANVAS_HEIGHT - 20;
    const barW = CANVAS_WIDTH - 48;
    const barH = 8;
    const tFrac = clamp(threatRef.current / 100, 0, 1);

    ctx.fillStyle = '#0D141C';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle =
      tFrac >= 0.75 ? THREAT_DANGER : tFrac >= 0.5 ? THREAT_WARN : THREAT_OK;
    if (tFrac > 0) {
      ctx.fillRect(barX, barY, Math.round(barW * tFrac), barH);
    }
    ctx.strokeStyle = '#335263';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barH);
  }, [writeBendOffset]);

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
      clearInputHolds();
      worldDistRef.current = 0;
      stageRef.current = 1;
      stagesClearedRef.current = 0;
      stageElapsedRef.current = 0;
      pickupsCountRef.current = 0;
      pickupScoreRef.current = 0;
      scoreRef.current = 0;
      comboRef.current = 0;
      threatRef.current = 0;
      playerAngleRef.current = Math.PI / 2;
      steerVelRef.current = 0;
      hopYRef.current = 0;
      hopVyRef.current = 0;
      invulnTimerRef.current = 0;
      slowTimerRef.current = 0;
      boostTimerRef.current = 0;
      shakeTimerRef.current = 0;
      stageBannerTimerRef.current = 0;
      stageBannerTextRef.current = '';
      ringScrollRef.current = 0;
      spawnObsCooldownRef.current = 1.25;
      spawnPickCooldownRef.current = 1.5;
      for (let i = 0; i < OBSTACLE_POOL_SIZE; i++) {
        obstaclesRef.current[i].active = false;
      }
      for (let i = 0; i < PICKUP_POOL_SIZE; i++) {
        pickupsRef.current[i].active = false;
      }
      phaseRef.current = nextPhase;
      setPhase(nextPhase);
      syncHud(true);
      renderFrame();
    },
    [clearInputHolds, renderFrame, syncHud]
  );

  const startRun = useCallback(() => {
    blurNameInputClean();
    setLastRunSummary(null);
    setIsPaused(false);
    isPausedRef.current = false;
    resetRunState('PLAYING');
    lastFrameTimeRef.current = 0;
    lastDrawTimeRef.current = 0;
    startLoopRef.current();
  }, [blurNameInputClean, resetRunState]);

  const enterNameEntry = useCallback(() => {
    clearInputHolds();
    const finalScore = computeTotalScore();
    scoreRef.current = finalScore;
    syncHud(true);
    setThreatPct(100);
    phaseRef.current = 'NAME_ENTRY';
    const names = getArcadeRecentNames();
    setRecentNames(names);
    recentNamesRef.current = names;
    setPlayerName('');
    playerNameRef.current = '';
    setLastRunSummary(
      `Stage ${stageRef.current} · ${pickupsCountRef.current} pickups · ${Math.floor(worldDistRef.current * 1.6)} dist`
    );
    const initialFocus: NameEntryFocus =
      names.length > 0 ? { kind: 'quick', index: 0 } : { kind: 'input' };
    nameFocusRef.current = initialFocus;
    setNameFocus(initialFocus);
    setPhase('NAME_ENTRY');
    renderFrame();
  }, [clearInputHolds, computeTotalScore, renderFrame, syncHud]);

  const commitScoreWithName = useCallback(
    (rawName: string) => {
      const finalScore = scoreRef.current;
      const cleanName = sanitizePlayerName(rawName) || 'Player';
      blurNameInputClean();
      const result = recordArcadeScore('soar2', cleanName, finalScore);
      setRecord(result.record);
      setRecentNames(result.recentNames);
      recentNamesRef.current = result.recentNames;
      setLastRunSummary(
        result.isNewTopScore
          ? `Last run: ${finalScore} · New #1 by ${cleanName}`
          : `Last run: ${finalScore} · Saved as ${cleanName}`
      );
      readyFocusRef.current = 'start';
      setReadyFocus('start');
      resetRunState('READY');
      startLoopRef.current();
      onScoreSavedRef.current?.(result.record);
    },
    [blurNameInputClean, resetRunState]
  );

  const skipScoreRecording = useCallback(() => {
    const finalScore = scoreRef.current;
    blurNameInputClean();
    setLastRunSummary(`Last run: ${finalScore} · Skipped`);
    readyFocusRef.current = 'start';
    setReadyFocus('start');
    resetRunState('READY');
    startLoopRef.current();
  }, [blurNameInputClean, resetRunState]);

  const openPause = useCallback(() => {
    if (phaseRef.current !== 'PLAYING' || isPausedRef.current) return;
    clearInputHolds();
    setPauseFocus(0);
    pauseFocusRef.current = 0;
    setIsPaused(true);
    isPausedRef.current = true;
    stopLoopRef.current();
  }, [clearInputHolds]);

  const resumeFromPause = useCallback(() => {
    if (!isPausedRef.current) return;
    clearInputHolds();
    setIsPaused(false);
    isPausedRef.current = false;
    lastFrameTimeRef.current = 0;
    lastDrawTimeRef.current = 0;
    startLoopRef.current();
  }, [clearInputHolds]);

  const exitGame = useCallback(() => {
    stopLoopRef.current();
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
    }
    clearInputHolds();
    setIsPaused(false);
    isPausedRef.current = false;
    onBackToArcadeRef.current();
  }, [clearInputHolds]);

  const handlePauseSelect = useCallback(
    (id: PauseMenuOption['id']) => {
      if (id === 'continue') resumeFromPause();
      else if (id === 'restart') startRun();
      else if (id === 'exit') exitGame();
    },
    [resumeFromPause, startRun, exitGame]
  );

  const triggerHop = useCallback(() => {
    if (hopYRef.current <= 0.01 && hopVyRef.current === 0) {
      hopVyRef.current = HOP_VELOCITY;
    }
  }, []);

  const handleDirection = useCallback(
    (dir: Soar2Direction) => {
      if (isPausedRef.current) {
        if (dir === 'up' || dir === 'left') {
          setPauseFocus((prev) => {
            const next = (prev - 1 + PAUSE_OPTIONS.length) % PAUSE_OPTIONS.length;
            pauseFocusRef.current = next;
            return next;
          });
        } else if (dir === 'down' || dir === 'right') {
          setPauseFocus((prev) => {
            const next = (prev + 1) % PAUSE_OPTIONS.length;
            pauseFocusRef.current = next;
            return next;
          });
        }
        return;
      }

      const currentPhase = phaseRef.current;

      if (currentPhase === 'PLAYING') {
        if (dir === 'left' || dir === 'right') {
          const now = performance.now();
          const isHeld =
            dir === 'left'
              ? kbHoldRef.current.left || hwHoldRef.current.leftUntil > now
              : kbHoldRef.current.right || hwHoldRef.current.rightUntil > now;
          const until = now + HW_HOLD_SAFETY_MS;
          if (dir === 'left') {
            hwHoldRef.current.leftUntil = until;
            hwHoldRef.current.rightUntil = 0;
          } else {
            hwHoldRef.current.rightUntil = until;
            hwHoldRef.current.leftUntil = 0;
          }
          if (!isHeld) {
            steerVelRef.current = clamp(
              steerVelRef.current +
                (dir === 'left' ? -STEER_TAP_IMPULSE : STEER_TAP_IMPULSE),
              -STEER_MAX_SPEED,
              STEER_MAX_SPEED
            );
          }
        } else if (dir === 'up') {
          triggerHop();
        }
        return;
      }

      if (currentPhase === 'READY') {
        if (dir === 'up' || dir === 'down') {
          const next = readyFocusRef.current === 'start' ? 'back' : 'start';
          readyFocusRef.current = next;
          setReadyFocus(next);
        }
        return;
      }

      if (currentPhase === 'NAME_ENTRY') {
        const names = recentNamesRef.current;
        const current = nameFocusRef.current;
        const hasQuick = names.length > 0;

        if (current.kind === 'quick') {
          if (dir === 'left' && current.index > 0) {
            const next: NameEntryFocus = { kind: 'quick', index: current.index - 1 };
            nameFocusRef.current = next;
            setNameFocus(next);
          } else if (dir === 'right' && current.index < names.length - 1) {
            const next: NameEntryFocus = { kind: 'quick', index: current.index + 1 };
            nameFocusRef.current = next;
            setNameFocus(next);
          } else if (dir === 'down') {
            const next: NameEntryFocus = { kind: 'input' };
            nameFocusRef.current = next;
            setNameFocus(next);
          }
          return;
        }

        if (current.kind === 'input') {
          if (dir === 'up' && hasQuick) {
            const next: NameEntryFocus = { kind: 'quick', index: 0 };
            nameFocusRef.current = next;
            setNameFocus(next);
          } else if (dir === 'down' || dir === 'right') {
            const next: NameEntryFocus = { kind: 'save' };
            nameFocusRef.current = next;
            setNameFocus(next);
          }
          return;
        }

        if (current.kind === 'save') {
          if (dir === 'up' || dir === 'left') {
            const next: NameEntryFocus = { kind: 'input' };
            nameFocusRef.current = next;
            setNameFocus(next);
          } else if (dir === 'right') {
            const next: NameEntryFocus = { kind: 'skip' };
            nameFocusRef.current = next;
            setNameFocus(next);
          }
          return;
        }

        if (current.kind === 'skip') {
          if (dir === 'up') {
            const next: NameEntryFocus = { kind: 'input' };
            nameFocusRef.current = next;
            setNameFocus(next);
          } else if (dir === 'left') {
            const next: NameEntryFocus = { kind: 'save' };
            nameFocusRef.current = next;
            setNameFocus(next);
          }
        }
      }
    },
    [triggerHop]
  );

  const handleConfirm = useCallback(() => {
    if (isPausedRef.current) {
      const opt = PAUSE_OPTIONS[pauseFocusRef.current];
      if (opt) handlePauseSelect(opt.id);
      return;
    }

    const currentPhase = phaseRef.current;

    if (currentPhase === 'READY') {
      if (readyFocusRef.current === 'back') exitGame();
      else startRun();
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
  }, [
    commitScoreWithName,
    exitGame,
    handlePauseSelect,
    skipScoreRecording,
    startRun,
    triggerHop,
  ]);

  const handleBack = useCallback(() => {
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
      return;
    }
    if (isPausedRef.current) {
      resumeFromPause();
      return;
    }
    if (phaseRef.current === 'PLAYING') {
      openPause();
      return;
    }
    exitGame();
  }, [exitGame, openPause, resumeFromPause]);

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
    () => ({ handleDirection, handleConfirm, handleBack, handleHome }),
    [handleDirection, handleConfirm, handleBack, handleHome]
  );

  // Sync visual DOM focus when navigating the name input inside NAME_ENTRY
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

  // Smooth hold-to-orbit keyboard & hardware D-pad release listeners during PLAYING
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPausedRef.current || phaseRef.current !== 'PLAYING') {
        return;
      }
      const dir = mapDirectionKey(e);
      if (dir === 'left' || dir === 'right') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat && !kbHoldRef.current[dir]) {
          steerVelRef.current = clamp(
            steerVelRef.current +
              (dir === 'left' ? -STEER_TAP_IMPULSE : STEER_TAP_IMPULSE),
            -STEER_MAX_SPEED,
            STEER_MAX_SPEED
          );
        }
        kbHoldRef.current[dir] = true;
      } else if (dir === 'up' || e.code === 'Space' || mapConfirmKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          triggerHop();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const dir = mapDirectionKey(e);
      if (dir === 'left' || dir === 'right') {
        kbHoldRef.current[dir] = false;
      }
    };

    const onHwDpadUp = (e: Event) => {
      const detail = (e as CustomEvent<{ dir?: string } | undefined>).detail;
      const dir = detail?.dir;
      if (dir === 'left') hwHoldRef.current.leftUntil = 0;
      else if (dir === 'right') hwHoldRef.current.rightUntil = 0;
      else clearInputHolds();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('tv-hardware-dpad-up', onHwDpadUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('tv-hardware-dpad-up', onHwDpadUp);
    };
  }, [clearInputHolds, triggerHop]);

  // Main ~30fps rAF loop with full background suspension & cleanup
  useEffect(() => {
    const stopLoop = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const tick = (nowMs: number) => {
      rafRef.current = null;
      if (document.visibilityState === 'hidden' || isPausedRef.current) {
        return;
      }

      if (
        lastDrawTimeRef.current > 0 &&
        nowMs - lastDrawTimeRef.current < TARGET_FRAME_INTERVAL_MS
      ) {
        rafRef.current = window.requestAnimationFrame(tick);
        return;
      }

      const rawDt =
        lastFrameTimeRef.current > 0
          ? nowMs - lastFrameTimeRef.current
          : TARGET_FRAME_INTERVAL_MS;
      const dt = clamp(rawDt, 0, MAX_FRAME_DELTA_MS) / 1000;
      lastFrameTimeRef.current = nowMs;
      lastDrawTimeRef.current = nowMs;

      if (phaseRef.current === 'READY') {
        // Gentle idle cruise preview behind the Start + Leaderboard screen
        worldDistRef.current += 2.2 * dt;
        ringScrollRef.current += 2.2 * dt;
        renderFrame();
        rafRef.current = window.requestAnimationFrame(tick);
        return;
      }

      if (phaseRef.current !== 'PLAYING') {
        return;
      }

      // 1. Update timers
      if (invulnTimerRef.current > 0) {
        invulnTimerRef.current = Math.max(0, invulnTimerRef.current - dt);
      }
      if (slowTimerRef.current > 0) {
        slowTimerRef.current = Math.max(0, slowTimerRef.current - dt);
      }
      if (boostTimerRef.current > 0) {
        boostTimerRef.current = Math.max(0, boostTimerRef.current - dt);
      }
      if (shakeTimerRef.current > 0) {
        shakeTimerRef.current = Math.max(0, shakeTimerRef.current - dt);
      }
      if (stageBannerTimerRef.current > 0) {
        stageBannerTimerRef.current = Math.max(0, stageBannerTimerRef.current - dt);
      }

      // 2. Forward speed & stage progression
      const stg = stageRef.current;
      const baseSpeed = Math.min(
        MAX_FORWARD_SPEED,
        BASE_FORWARD_SPEED + (stg - 1) * SPEED_PER_STAGE
      );
      const speedMult =
        (slowTimerRef.current > 0 ? HIT_SLOW_MULT : 1) *
        (boostTimerRef.current > 0 ? BOOST_SPEED_MULT : 1);
      const fwdSpeed = baseSpeed * speedMult;

      worldDistRef.current += fwdSpeed * dt;
      ringScrollRef.current += fwdSpeed * dt;
      stageElapsedRef.current += dt;

      // Threat bar fills steadily across 30s stage
      threatRef.current += (CLEAN_STAGE_THREAT_FILL / STAGE_DURATION_SEC) * dt;

      // 3. Continuous 360° angular orbit steering + radial inward hop
      const kb = kbHoldRef.current;
      const hw = hwHoldRef.current;
      const stick = readLeftStickInput();
      const leftHeld =
        kb.left || nowMs < hw.leftUntil || stick.x <= -LEFT_STICK_DEADZONE;
      const rightHeld =
        kb.right || nowMs < hw.rightUntil || stick.x >= LEFT_STICK_DEADZONE;

      if (stick.y <= -0.45) {
        triggerHop();
      }

      if (leftHeld && !rightHeld) {
        const strength =
          stick.x <= -LEFT_STICK_DEADZONE ? Math.min(1, Math.abs(stick.x)) : 1;
        steerVelRef.current -= STEER_ACCEL * Math.max(0.65, strength) * dt;
      } else if (rightHeld && !leftHeld) {
        const strength =
          stick.x >= LEFT_STICK_DEADZONE ? Math.min(1, Math.abs(stick.x)) : 1;
        steerVelRef.current += STEER_ACCEL * Math.max(0.65, strength) * dt;
      } else {
        steerVelRef.current *= Math.max(0, 1 - STEER_DAMPING * dt);
        if (Math.abs(steerVelRef.current) < 0.02) {
          steerVelRef.current = 0;
        }
      }

      steerVelRef.current = clamp(
        steerVelRef.current,
        -STEER_MAX_SPEED,
        STEER_MAX_SPEED
      );

      // Holding Left (steerVel < 0) always increases angle (clockwise) all 360° around.
      playerAngleRef.current = normalizeAngle(
        playerAngleRef.current - steerVelRef.current * dt
      );

      // Short radial inward hop physics (lifts toward tunnel center, falls back to wall beneath glider)
      if (hopYRef.current > 0 || hopVyRef.current > 0) {
        hopYRef.current += hopVyRef.current * dt;
        hopVyRef.current -= HOP_GRAVITY * dt;
        if (hopYRef.current <= 0) {
          hopYRef.current = 0;
          hopVyRef.current = 0;
        }
      }

      // 4. Spawn pooled obstacles & pickups
      spawnObsCooldownRef.current -= dt;
      if (spawnObsCooldownRef.current <= 0) {
        spawnObstacle(stg);
        const minGap = Math.max(0.72, 1.55 - (stg - 1) * 0.11);
        const jitter = Math.random() * 0.55;
        spawnObsCooldownRef.current = minGap + jitter;
      }

      spawnPickCooldownRef.current -= dt;
      if (spawnPickCooldownRef.current <= 0) {
        spawnPickup(stg);
        spawnPickCooldownRef.current = 1.6 + Math.random() * 1.1;
      }

      const pR = PLAYER_BASE_R - hopYRef.current;
      const pAngle = playerAngleRef.current;
      const pxLocal = Math.cos(pAngle) * pR;
      const pyLocal = Math.sin(pAngle) * pR;

      // 5. Move & collide obstacles (exact same fixed polar angle space as renderer)
      const obsPool = obstaclesRef.current;
      for (let i = 0; i < OBSTACLE_POOL_SIZE; i++) {
        const obs = obsPool[i];
        if (!obs.active) continue;
        obs.z -= fwdSpeed * dt;
        if (obs.kind === 'sweep_spike') {
          obs.angle = normalizeAngle(obs.angle + obs.rotSpeed * dt);
        }

        if (
          !obs.hit &&
          invulnTimerRef.current <= 0 &&
          obs.z <= PLAYER_Z + 0.3 &&
          obs.z >= PLAYER_Z - 0.3
        ) {
          let collided = false;
          if (obs.kind === 'rim_block') {
            if (pR + PLAYER_HIT_RADIUS >= obs.innerR) {
              const pad = PLAYER_HIT_RADIUS / Math.max(0.32, pR);
              if (absAngleDiff(pAngle, obs.angle) <= obs.arcSpan * 0.5 + pad) {
                collided = true;
              }
            }
          } else if (obs.kind === 'spike') {
            collided = hitsInwardSpike(pR, pAngle, obs.angle, obs.arcSpan, obs.innerR);
          } else if (obs.kind === 'sweep_spike') {
            collided =
              hitsInwardSpike(pR, pAngle, obs.angle, obs.arcSpan, obs.innerR) ||
              hitsInwardSpike(
                pR,
                pAngle,
                normalizeAngle(obs.angle + Math.PI),
                obs.arcSpan,
                obs.innerR
              );
          } else if (obs.kind === 'gap_gate') {
            const inOpenGap =
              absAngleDiff(pAngle, obs.angle) <= obs.arcSpan * 0.48 + 0.04;
            if (!inOpenGap && pR + PLAYER_HIT_RADIUS >= obs.innerR) {
              collided = true;
            }
          }

          if (collided) {
            obs.hit = true;
            comboRef.current = 0;
            slowTimerRef.current = HIT_SLOW_DURATION_SEC;
            invulnTimerRef.current = HIT_INVULN_SEC;
            shakeTimerRef.current = SHAKE_DURATION_SEC;
            boostTimerRef.current = 0;
            threatRef.current = Math.min(100, threatRef.current + HIT_THREAT_PENALTY);
          }
        }

        if (obs.z < NEAR_Z) {
          obs.active = false;
        }
      }

      // 6. Move & collect pickups
      const pickPool = pickupsRef.current;
      for (let i = 0; i < PICKUP_POOL_SIZE; i++) {
        const pick = pickPool[i];
        if (!pick.active) continue;
        pick.z -= fwdSpeed * dt;

        if (
          !pick.collected &&
          pick.z <= PLAYER_Z + 0.4 &&
          pick.z >= PLAYER_Z - 0.4
        ) {
          if (pick.kind === 'coin') {
            const cxLocal = Math.cos(pick.angle) * pick.radius;
            const cyLocal = Math.sin(pick.angle) * pick.radius;
            const dist = Math.hypot(pxLocal - cxLocal, pyLocal - cyLocal);
            if (dist <= 0.25) {
              pick.collected = true;
              pickupsCountRef.current += 1;
              comboRef.current += 1;
              const comboBonus =
                Math.min(comboRef.current, COMBO_BONUS_MAX_STACK) * COMBO_BONUS_STEP;
              pickupScoreRef.current += COIN_SCORE + comboBonus;
              threatRef.current = Math.max(0, threatRef.current - PICKUP_THREAT_RELIEF);
            }
          } else if (
            pR >= 0.34 &&
            absAngleDiff(pAngle, pick.angle) <= pick.arcSpan * 0.56
          ) {
            pick.collected = true;
            pickupsCountRef.current += 1;
            comboRef.current += 1;
            boostTimerRef.current = BOOST_DURATION_SEC;
            pickupScoreRef.current += BOOST_SCORE;
            threatRef.current = Math.max(0, threatRef.current - BOOST_THREAT_RELIEF);
          }
        }

        if (pick.z < NEAR_Z) {
          pick.active = false;
        }
      }

      // 7. Check threat game over vs 30s stage clear
      if (threatRef.current >= 100) {
        enterNameEntry();
        return;
      }

      if (stageElapsedRef.current >= STAGE_DURATION_SEC) {
        stagesClearedRef.current += 1;
        stageRef.current += 1;
        stageElapsedRef.current = 0;
        threatRef.current = Math.min(threatRef.current, 12);
        stageBannerTextRef.current = `Stage ${stageRef.current - 1} Clear!`;
        stageBannerTimerRef.current = STAGE_BANNER_SEC;
      }

      syncHud(false);
      renderFrame();
      rafRef.current = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (
        rafRef.current !== null ||
        document.visibilityState === 'hidden' ||
        isPausedRef.current
      ) {
        return;
      }
      lastFrameTimeRef.current = 0;
      lastDrawTimeRef.current = 0;
      rafRef.current = window.requestAnimationFrame(tick);
    };

    startLoopRef.current = startLoop;
    stopLoopRef.current = stopLoop;

    const suspendForBackground = () => {
      stopLoop();
      clearInputHolds();
      if (phaseRef.current === 'PLAYING' && !isPausedRef.current) {
        openPause();
      }
    };

    const resumeFromForeground = () => {
      if (document.visibilityState === 'hidden') {
        suspendForBackground();
        return;
      }
      if (
        !isPausedRef.current &&
        (phaseRef.current === 'READY' || phaseRef.current === 'PLAYING')
      ) {
        startLoop();
      }
    };

    document.addEventListener('visibilitychange', resumeFromForeground);
    window.addEventListener('pagehide', suspendForBackground);
    window.addEventListener('pageshow', resumeFromForeground);
    window.addEventListener('tv-app-background', suspendForBackground);
    window.addEventListener('tv-app-foreground', resumeFromForeground);

    renderFrame();
    startLoop();

    return () => {
      startLoopRef.current = () => {};
      stopLoopRef.current = () => {};
      document.removeEventListener('visibilitychange', resumeFromForeground);
      window.removeEventListener('pagehide', suspendForBackground);
      window.removeEventListener('pageshow', resumeFromForeground);
      window.removeEventListener('tv-app-background', suspendForBackground);
      window.removeEventListener('tv-app-foreground', resumeFromForeground);
      stopLoop();
      clearInputHolds();
      releaseCanvasRef(canvasRef);
      nameInputRef.current = null;
      obstaclesRef.current = [];
      pickupsRef.current = [];
      drawItemsRef.current = [];
    };
  }, [
    clearInputHolds,
    enterNameEntry,
    openPause,
    renderFrame,
    spawnObstacle,
    spawnPickup,
    syncHud,
    triggerHop,
  ]);

  return (
    <div className="tv-surface relative flex w-full max-w-[760px] flex-col gap-3 rounded-3xl border border-white/15 bg-[#050608]/95 p-5 text-white shadow-2xl backdrop-blur-2xl sm:gap-4 sm:p-6">
      {/* Header HUD */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-lg font-medium tracking-tight text-[#ECFBFF] sm:text-xl">
            Soar 2
          </h2>
          <span className="text-xs text-[#4BEBFF]/80 tabular-nums sm:text-sm">
            Stage {stage} · {timeLeftSec}s
          </span>
          {combo > 1 && (
            <span className="text-xs font-medium text-[#4DFFB8] tabular-nums">
              {combo}x combo
            </span>
          )}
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

      {/* 2.5D Tunnel Canvas Arena (640x360 scaled cleanly by CSS) */}
      <div
        className="relative aspect-video w-full overflow-hidden rounded-2xl border border-[#4BEBFF]/25 bg-[#050608]"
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

        {/* READY (Start) Screen with Full Soar 2 Leaderboard */}
        {phase === 'READY' && (
          <div className="absolute inset-0 flex flex-col justify-between gap-3 bg-[#050608]/82 p-4 sm:flex-row sm:items-stretch sm:gap-5 sm:p-5">
            <div className="flex flex-1 flex-col justify-center gap-3">
              <div>
                <p className="font-display text-2xl font-light tracking-tight text-[#ECFBFF] sm:text-3xl">
                  Soar 2
                </p>
                <p className="mt-1 text-xs text-white/65 sm:text-sm">
                  Left / Right orbit 360° · Up / OK jump
                </p>
                <p className="mt-1 text-xs text-[#4BEBFF]/75">
                  Survive 30s stages · Jump low hurdles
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
                onFocus={() => {
                  readyFocusRef.current = 'start';
                  setReadyFocus('start');
                }}
                onClick={startRun}
                className={`min-h-[44px] w-full max-w-[200px] rounded-xl border px-5 text-sm font-medium transition-colors focus-visible:outline-none ${
                  readyFocus === 'start'
                    ? 'border-[#ECFBFF] bg-[#4BEBFF]/22 text-[#ECFBFF]'
                    : 'border-[#4BEBFF]/35 bg-white/8 text-white/85 hover:bg-[#4BEBFF]/15'
                }`}
              >
                Start
              </button>
            </div>

            <div className="flex min-h-0 w-full flex-col border-t border-[#4BEBFF]/18 pt-3 sm:w-[270px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-xs font-medium tracking-wide text-[#4BEBFF]/85 uppercase">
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
                      onFocus={() => {
                        const next: NameEntryFocus = { kind: 'quick', index: idx };
                        nameFocusRef.current = next;
                        setNameFocus(next);
                      }}
                      onClick={() => commitScoreWithName(name)}
                      className={`min-h-[44px] rounded-xl border px-4 text-xs font-medium transition-colors sm:text-sm ${
                        isFocused
                          ? 'border-[#ECFBFF] bg-[#4BEBFF]/24 text-[#ECFBFF]'
                          : 'border-[#4BEBFF]/25 bg-white/8 text-white/85 hover:bg-[#4BEBFF]/16'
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
                onFocus={() => {
                  const next: NameEntryFocus = { kind: 'input' };
                  nameFocusRef.current = next;
                  setNameFocus(next);
                }}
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
                      const next: NameEntryFocus = { kind: 'save' };
                      nameFocusRef.current = next;
                      setNameFocus(next);
                    }
                  }
                }}
                className={`min-h-[44px] min-w-[160px] flex-1 rounded-xl border bg-white/8 px-3.5 text-sm text-white placeholder-white/40 focus:outline-none ${
                  nameFocus.kind === 'input'
                    ? 'border-[#ECFBFF] ring-1 ring-[#4BEBFF]/45'
                    : 'border-[#4BEBFF]/25'
                }`}
              />
              <button
                type="submit"
                tabIndex={-1}
                onFocus={() => {
                  const next: NameEntryFocus = { kind: 'save' };
                  nameFocusRef.current = next;
                  setNameFocus(next);
                }}
                className={`min-h-[44px] rounded-xl border px-5 text-sm font-medium transition-colors ${
                  nameFocus.kind === 'save'
                    ? 'border-[#ECFBFF] bg-[#4BEBFF]/24 text-[#ECFBFF]'
                    : 'border-[#4BEBFF]/35 bg-white/12 text-white/85 hover:bg-[#4BEBFF]/20'
                }`}
              >
                Save
              </button>
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => {
                  const next: NameEntryFocus = { kind: 'skip' };
                  nameFocusRef.current = next;
                  setNameFocus(next);
                }}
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

      {/* Footer hints */}
      <div className="flex items-center justify-between gap-4 text-xs text-white/55 sm:text-sm">
        <span>
          {phase === 'PLAYING'
            ? 'Left / Right orbit 360° · Up / OK jump · Back to Pause'
            : phase === 'NAME_ENTRY'
            ? 'D-pad choose · OK select · Skip leaves leaderboard unchanged'
            : 'OK start · Back to Arcade'}
        </span>
        <button
          type="button"
          tabIndex={-1}
          onClick={handleBack}
          className={`inline-flex min-h-[44px] items-center rounded-xl border px-4 text-xs font-medium transition-colors sm:text-sm ${
            phase === 'READY' && readyFocus === 'back'
              ? 'border-[#ECFBFF] bg-[#4BEBFF]/18 text-[#ECFBFF]'
              : 'border-transparent text-white/75 hover:bg-white/10 hover:text-white'
          }`}
        >
          {phase === 'PLAYING' ? 'Pause' : 'Back'}
        </button>
      </div>

      {isPaused && (
        <ArcadePauseOverlay
          title="Soar 2"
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

Soar2ArcadeOverlay.displayName = 'Soar2ArcadeOverlay';
