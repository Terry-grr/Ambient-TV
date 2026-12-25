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

export type ArcadeDirection = 'up' | 'down' | 'left' | 'right';
type GamePhase = 'READY' | 'PLAYING' | 'NAME_ENTRY';
type PowerUpKind = 'extra-ball' | 'slow' | 'wide' | 'extra-life';

export interface BlockBreakerHandle {
  handleDirection: (dir: ArcadeDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface BlockBreakerOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  row: number;
  alive: boolean;
}

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  stuck: boolean;
  trail: { x: number; y: number }[];
}

interface PowerUpDrop {
  kind: PowerUpKind;
  x: number;
  y: number;
  vy: number;
}

interface DissolveGhost {
  x: number;
  y: number;
  w: number;
  h: number;
  age: number;
  duration: number;
}

interface ShardParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  duration: number;
}

type NameEntryFocus =
  | { kind: 'quick'; index: number }
  | { kind: 'input' }
  | { kind: 'save' }
  | { kind: 'skip' };

// Modest 16:9 internal canvas resolution matching Snake
const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 360;
const BALL_RADIUS = 5;
const PADDLE_Y = 332;
const PADDLE_HEIGHT = 11;
const NORMAL_PADDLE_WIDTH = 96;
const WIDE_PADDLE_WIDTH = 144;
const PADDLE_MIN_SPEED_PX_PER_SEC = 240;
const PADDLE_MAX_SPEED_PX_PER_SEC = 760;
const PADDLE_ACCEL_RAMP_MS = 650;
const PADDLE_TAP_NUDGE_PX = 20;
const HW_HOLD_SAFETY_MS = 560;

const BLOCK_COLS = 10;
const BLOCK_ROWS = 6;
const BLOCK_MARGIN_X = 24;
const BLOCK_GAP = 6;
const BLOCK_TOP_Y = 48;
const BLOCK_HEIGHT = 18;
const BLOCK_WIDTH =
  (CANVAS_WIDTH - BLOCK_MARGIN_X * 2 - BLOCK_GAP * (BLOCK_COLS - 1)) /
  BLOCK_COLS;

const INITIAL_LIVES = 3;
const MAX_ACTIVE_BALLS = 6;
const BASE_BALL_SPEED = 205;
const SPEED_PER_LEVEL = 14;
const SPEED_PER_BLOCK = 1.6;
const MAX_BASE_SPEED = 360;
const SLOW_MULTIPLIER = 0.68;
const SLOW_DURATION_MS = 8000;
const WIDE_DURATION_MS = 10000;
const LEVEL_BANNER_MS = 1350;
const MAX_FRAME_DELTA_MS = 100;
const MAX_SUBSTEP_DIST = 3.5;

const POWERUP_DROP_CHANCE = 0.22;
const POWERUP_FALL_SPEED = 94;
const POWERUP_HALF_W = 14;
const POWERUP_HALF_H = 8;

const POWERUP_GLYPHS: Record<PowerUpKind, string> = {
  'extra-ball': '+B',
  slow: 'SL',
  wide: 'WD',
  'extra-life': '+L',
};

const POWERUP_LABELS: Record<PowerUpKind, string> = {
  'extra-ball': '+1 Ball',
  slow: 'Slow Down',
  wide: 'Wide Bar',
  'extra-life': '+1 Life',
};

// 6 distinct handcrafted level patterns (0 = empty, 1 = normal, 2 = armored)
const LEVEL_PATTERNS: number[][][] = [
  // 1. Classic Wall
  [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  // 2. Archway
  [
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 0, 0, 0, 0, 0, 0, 1, 1],
    [1, 1, 0, 1, 1, 1, 1, 0, 1, 1],
    [1, 1, 0, 0, 0, 0, 0, 0, 1, 1],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  // 3. Checkerboard
  [
    [2, 0, 1, 0, 2, 0, 1, 0, 2, 0],
    [0, 1, 0, 2, 0, 2, 0, 1, 0, 1],
    [1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
    [0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
    [1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  // 4. Diamond
  [
    [0, 0, 0, 0, 2, 2, 0, 0, 0, 0],
    [0, 0, 0, 1, 1, 1, 1, 0, 0, 0],
    [0, 0, 2, 1, 1, 1, 1, 2, 0, 0],
    [0, 1, 1, 1, 2, 2, 1, 1, 1, 0],
    [0, 0, 1, 1, 1, 1, 1, 1, 0, 0],
    [0, 0, 0, 0, 1, 1, 0, 0, 0, 0],
  ],
  // 5. Twin Pillars
  [
    [0, 2, 2, 2, 0, 0, 2, 2, 2, 0],
    [0, 1, 1, 1, 0, 0, 1, 1, 1, 0],
    [0, 1, 2, 1, 0, 0, 1, 2, 1, 0],
    [0, 1, 1, 1, 0, 0, 1, 1, 1, 0],
    [0, 1, 1, 1, 0, 0, 1, 1, 1, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  // 6. Fortress
  [
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
    [2, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    [2, 1, 2, 2, 0, 0, 2, 2, 1, 2],
    [2, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    [1, 1, 0, 1, 2, 2, 1, 0, 1, 1],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  // 7. Chevron
  [
    [1, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    [1, 1, 0, 0, 0, 0, 0, 0, 1, 1],
    [2, 1, 1, 0, 0, 0, 0, 1, 1, 2],
    [0, 2, 1, 1, 0, 0, 1, 1, 2, 0],
    [0, 0, 2, 1, 1, 1, 1, 2, 0, 0],
    [0, 0, 0, 2, 2, 2, 2, 0, 0, 0],
  ],
  // 8. Crossroads
  [
    [1, 1, 0, 0, 2, 2, 0, 0, 1, 1],
    [1, 0, 0, 0, 2, 2, 0, 0, 0, 1],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
    [1, 0, 0, 0, 1, 1, 0, 0, 0, 1],
    [1, 1, 0, 0, 1, 1, 0, 0, 1, 1],
  ],
  // 9. Cascade
  [
    [2, 2, 1, 1, 0, 0, 0, 0, 0, 0],
    [0, 2, 2, 1, 1, 0, 0, 0, 0, 0],
    [0, 0, 2, 2, 1, 1, 0, 0, 0, 0],
    [0, 0, 0, 2, 2, 1, 1, 0, 0, 0],
    [0, 0, 0, 0, 2, 2, 1, 1, 0, 0],
    [0, 0, 0, 0, 0, 2, 2, 1, 1, 1],
  ],
  // 10. Honeycomb
  [
    [0, 2, 1, 2, 0, 0, 2, 1, 2, 0],
    [1, 1, 2, 1, 1, 1, 1, 2, 1, 1],
    [1, 0, 1, 1, 2, 2, 1, 1, 0, 1],
    [1, 1, 1, 0, 1, 1, 0, 1, 1, 1],
    [0, 1, 1, 1, 1, 1, 1, 1, 1, 0],
    [0, 0, 1, 0, 1, 1, 0, 1, 0, 0],
  ],
  // 11. Citadel
  [
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
    [2, 0, 0, 0, 0, 0, 0, 0, 0, 2],
    [2, 0, 2, 1, 1, 1, 1, 2, 0, 2],
    [2, 0, 1, 2, 2, 2, 2, 1, 0, 2],
    [2, 0, 1, 1, 0, 0, 1, 1, 0, 2],
    [2, 2, 2, 1, 0, 0, 1, 2, 2, 2],
  ],
  // 12. Labyrinth
  [
    [2, 2, 2, 2, 2, 2, 2, 2, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 1, 0, 1],
    [1, 1, 2, 2, 2, 2, 2, 2, 0, 1],
    [1, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    [1, 0, 2, 2, 2, 2, 2, 2, 2, 2],
    [1, 1, 1, 1, 0, 0, 1, 1, 1, 1],
  ],
];

function buildBlocksForLevel(level: number): Block[] {
  const patternIdx = (level - 1) % LEVEL_PATTERNS.length;
  const cycle = Math.floor((level - 1) / LEVEL_PATTERNS.length);
  const pattern = LEVEL_PATTERNS[patternIdx];
  const blocks: Block[] = [];

  for (let r = 0; r < BLOCK_ROWS; r++) {
    const rowData = pattern[r];
    for (let c = 0; c < BLOCK_COLS; c++) {
      const cell = rowData?.[c] ?? 0;
      if (cell <= 0) continue;
      // Add extra armored durability gradually on higher loops
      const hp = Math.min(3, cell + (cycle > 0 && r === 0 ? 1 : 0));
      blocks.push({
        x: BLOCK_MARGIN_X + c * (BLOCK_WIDTH + BLOCK_GAP),
        y: BLOCK_TOP_Y + r * (BLOCK_HEIGHT + BLOCK_GAP),
        w: BLOCK_WIDTH,
        h: BLOCK_HEIGHT,
        hp,
        maxHp: hp,
        row: r,
        alive: true,
      });
    }
  }
  return blocks;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function pickRandomPowerUpKind(): PowerUpKind {
  const roll = Math.random();
  if (roll < 0.39) return 'extra-ball';
  if (roll < 0.68) return 'slow';
  if (roll < 0.97) return 'wide';
  return 'extra-life'; // Rare: 3% of drops (~0.66% per broken block)
}

function mapHorizontalKey(
  e: KeyboardEvent
): 'left' | 'right' | null {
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

export const BlockBreakerOverlay = forwardRef<
  BlockBreakerHandle,
  BlockBreakerOverlayProps
>(({ onBackToArcade, onScoreSaved }, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const isHiddenRef = useRef<boolean>(
    typeof document !== 'undefined' && document.visibilityState === 'hidden'
  );
  const startLoopRef = useRef<() => void>(() => {});

  // All mutable simulation state stays strictly inside refs
  const phaseRef = useRef<GamePhase>('READY');
  const isPausedRef = useRef<boolean>(false);
  const pauseFocusRef = useRef<number>(0);
  const paddleXRef = useRef<number>((CANVAS_WIDTH - NORMAL_PADDLE_WIDTH) / 2);
  const paddleWRef = useRef<number>(NORMAL_PADDLE_WIDTH);
  const ballsRef = useRef<Ball[]>([]);
  const blocksRef = useRef<Block[]>(buildBlocksForLevel(1));
  const powerUpsRef = useRef<PowerUpDrop[]>([]);
  const ghostsRef = useRef<DissolveGhost[]>([]);
  const shardsRef = useRef<ShardParticle[]>([]);

  const scoreRef = useRef<number>(0);
  const levelRef = useRef<number>(1);
  const livesRef = useRef<number>(INITIAL_LIVES);
  const blocksBrokenThisLevelRef = useRef<number>(0);
  const slowRemainingMsRef = useRef<number>(0);
  const wideRemainingMsRef = useRef<number>(0);
  const levelBannerMsRef = useRef<number>(0);
  const toastTextRef = useRef<string | null>(null);
  const toastMsRef = useRef<number>(0);

  // Smooth hold-to-slide input flags (keyboard + native TV remote)
  const kbLeftHeldRef = useRef<boolean>(false);
  const kbRightHeldRef = useRef<boolean>(false);
  const hwLeftHeldUntilRef = useRef<number>(0);
  const hwRightHeldUntilRef = useRef<number>(0);
  const holdDirRef = useRef<'left' | 'right' | null>(null);
  const holdDurationMsRef = useRef<number>(0);

  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  // Lightweight React state synced only on discrete UI events
  const [phase, setPhase] = useState<GamePhase>('READY');
  const [score, setScore] = useState<number>(0);
  const [level, setLevel] = useState<number>(1);
  const [lives, setLives] = useState<number>(INITIAL_LIVES);
  const [slowSec, setSlowSec] = useState<number>(0);
  const [wideSec, setWideSec] = useState<number>(0);
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord('block-breaker')
  );
  const [recentNames, setRecentNames] = useState<string[]>(() =>
    getArcadeRecentNames()
  );
  const [lastRunScore, setLastRunScore] = useState<number | null>(null);
  const [lastRunNote, setLastRunNote] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string>('');
  const [readyFocus, setReadyFocus] = useState<'start' | 'back'>('start');
  const [nameFocus, setNameFocus] = useState<NameEntryFocus>({ kind: 'input' });
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [pauseFocus, setPauseFocus] = useState<number>(0);

  const highScore = record.highScore;
  const isNewTopPending = score > highScore;

  const recentNamesRef = useRef(recentNames);
  recentNamesRef.current = recentNames;
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;
  const readyFocusRef = useRef(readyFocus);
  readyFocusRef.current = readyFocus;
  const nameFocusRef = useRef(nameFocus);
  nameFocusRef.current = nameFocus;
  const slowSecRef = useRef(0);
  const wideSecRef = useRef(0);

  const clearHoldFlags = useCallback(() => {
    kbLeftHeldRef.current = false;
    kbRightHeldRef.current = false;
    hwLeftHeldUntilRef.current = 0;
    hwRightHeldUntilRef.current = 0;
    holdDirRef.current = null;
    holdDurationMsRef.current = 0;
  }, []);

  const createServedBall = useCallback((): Ball => {
    return {
      x: paddleXRef.current + paddleWRef.current / 2,
      y: PADDLE_Y - BALL_RADIUS - 1,
      vx: 0,
      vy: 0,
      stuck: true,
      trail: [],
    };
  }, []);

  const getCurrentTargetSpeed = useCallback((): number => {
    const raw =
      BASE_BALL_SPEED +
      (levelRef.current - 1) * SPEED_PER_LEVEL +
      blocksBrokenThisLevelRef.current * SPEED_PER_BLOCK;
    const capped = Math.min(MAX_BASE_SPEED, raw);
    return slowRemainingMsRef.current > 0 ? capped * SLOW_MULTIPLIER : capped;
  }, []);

  const launchStuckBalls = useCallback(() => {
    const speed = getCurrentTargetSpeed();
    for (const ball of ballsRef.current) {
      if (!ball.stuck) continue;
      const spread = (Math.random() - 0.5) * 0.5; // gentle non-vertical launch
      const angle = -Math.PI / 2 + spread;
      ball.vx = Math.cos(angle) * speed;
      ball.vy = Math.sin(angle) * speed;
      ball.stuck = false;
    }
  }, [getCurrentTargetSpeed]);

  const spawnBlockDissolve = useCallback((block: Block) => {
    ghostsRef.current.push({
      x: block.x,
      y: block.y,
      w: block.w,
      h: block.h,
      age: 0,
      duration: 320,
    });
    const shardCount = 7;
    for (let i = 0; i < shardCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 32 + Math.random() * 78;
      shardsRef.current.push({
        x: block.x + Math.random() * block.w,
        y: block.y + Math.random() * block.h,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 18,
        size: 2.5 + Math.random() * 3.5,
        age: 0,
        duration: 280 + Math.random() * 190,
      });
    }
  }, []);

  const loadLevel = useCallback(
    (nextLevel: number, showBanner: boolean) => {
      levelRef.current = nextLevel;
      setLevel(nextLevel);
      blocksBrokenThisLevelRef.current = 0;
      blocksRef.current = buildBlocksForLevel(nextLevel);
      powerUpsRef.current = [];
      ghostsRef.current = [];
      shardsRef.current = [];
      paddleWRef.current =
        wideRemainingMsRef.current > 0
          ? WIDE_PADDLE_WIDTH
          : NORMAL_PADDLE_WIDTH;
      paddleXRef.current = Math.max(
        6,
        Math.min(
          CANVAS_WIDTH - paddleWRef.current - 6,
          (CANVAS_WIDTH - paddleWRef.current) / 2
        )
      );
      ballsRef.current = [createServedBall()];
      if (showBanner) {
        levelBannerMsRef.current = LEVEL_BANNER_MS;
      }
    },
    [createServedBall]
  );

  const normalizeBallSpeed = useCallback((ball: Ball, targetSpeed: number) => {
    if (ball.stuck) return;
    const mag = Math.hypot(ball.vx, ball.vy);
    if (mag < 0.001) {
      ball.vx = targetSpeed * 0.35;
      ball.vy = -targetSpeed * 0.93;
      return;
    }
    let vx = (ball.vx / mag) * targetSpeed;
    let vy = (ball.vy / mag) * targetSpeed;
    // Prevent nearly flat horizontal infinite bounces
    const minVy = targetSpeed * 0.28;
    if (Math.abs(vy) < minVy) {
      const signY = vy >= 0 ? 1 : -1;
      const signX = vx >= 0 ? 1 : -1;
      vy = signY * minVy;
      vx = signX * Math.sqrt(Math.max(0, targetSpeed * targetSpeed - vy * vy));
    }
    ball.vx = vx;
    ball.vy = vy;
  }, []);

  const renderFrame = useCallback((nowMs: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Arena background
    ctx.fillStyle = '#07080A';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // 2. Subtle hairline dot matrix
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (let gx = 32; gx < CANVAS_WIDTH; gx += 32) {
      for (let gy = 36; gy < CANVAS_HEIGHT - 28; gy += 32) {
        ctx.fillRect(gx - 0.5, gy - 0.5, 1, 1);
      }
    }

    // 3. Solid walls on top, left, and right (open bottom floor)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(1, CANVAS_HEIGHT);
    ctx.lineTo(1, 1);
    ctx.lineTo(CANVAS_WIDTH - 1, 1);
    ctx.lineTo(CANVAS_WIDTH - 1, CANVAS_HEIGHT);
    ctx.stroke();

    // 4. Blocks
    for (const block of blocksRef.current) {
      if (!block.alive) continue;
      const rowAlpha = 0.86 - Math.min(block.row, 5) * 0.09;
      if (block.hp >= 2) {
        ctx.fillStyle = `rgba(248, 250, 252, ${(rowAlpha * 0.92).toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(226, 232, 240, ${(rowAlpha * 0.62).toFixed(3)})`;
      }
      drawRoundedRect(ctx, block.x, block.y, block.w, block.h, 4);
      ctx.fill();

      ctx.strokeStyle =
        block.hp >= 2
          ? 'rgba(255, 255, 255, 0.92)'
          : 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = block.hp >= 2 ? 1.5 : 1;
      ctx.stroke();

      // Subtle inner crack line on damaged multi-hit blocks
      if (block.maxHp >= 2 && block.hp < block.maxHp) {
        ctx.strokeStyle = 'rgba(7, 8, 10, 0.65)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(block.x + block.w * 0.32, block.y + 3);
        ctx.lineTo(block.x + block.w * 0.48, block.y + block.h * 0.55);
        ctx.lineTo(block.x + block.w * 0.66, block.y + block.h - 3);
        ctx.stroke();
      }
    }

    // 5. Dissolving block shells
    for (const ghost of ghostsRef.current) {
      const t = Math.min(1, ghost.age / ghost.duration);
      const shrink = t * 6;
      const alpha = (1 - t) * 0.55;
      ctx.strokeStyle = `rgba(248, 250, 252, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.2;
      drawRoundedRect(
        ctx,
        ghost.x + shrink / 2,
        ghost.y + shrink / 2,
        Math.max(1, ghost.w - shrink),
        Math.max(1, ghost.h - shrink),
        4
      );
      ctx.stroke();
    }

    // 6. Dissolve shard particles
    for (const shard of shardsRef.current) {
      const t = Math.min(1, shard.age / shard.duration);
      const alpha = (1 - t) * 0.85;
      const s = shard.size * (1 - t * 0.45);
      ctx.fillStyle = `rgba(248, 250, 252, ${alpha.toFixed(3)})`;
      ctx.fillRect(shard.x - s / 2, shard.y - s / 2, s, s);
    }

    // 7. Falling power-up capsules
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 9px system-ui, -apple-system, sans-serif';
    for (const drop of powerUpsRef.current) {
      const pulse = 0.72 + 0.28 * Math.sin(nowMs * 0.01);
      ctx.fillStyle = 'rgba(15, 20, 30, 0.92)';
      drawRoundedRect(
        ctx,
        drop.x - POWERUP_HALF_W,
        drop.y - POWERUP_HALF_H,
        POWERUP_HALF_W * 2,
        POWERUP_HALF_H * 2,
        6
      );
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 255, 255, ${pulse.toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(POWERUP_GLYPHS[drop.kind], drop.x, drop.y + 0.5);
    }

    // 8. Paddle bar
    const pw = paddleWRef.current;
    const px = paddleXRef.current;
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, px, PADDLE_Y, pw, PADDLE_HEIGHT, 5.5);
    ctx.fill();
    if (wideRemainingMsRef.current > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, px - 2, PADDLE_Y - 2, pw + 4, PADDLE_HEIGHT + 4, 7);
      ctx.stroke();
    }

    // 9. Balls + subtle trails
    for (const ball of ballsRef.current) {
      for (let i = 0; i < ball.trail.length; i++) {
        const pt = ball.trail[i];
        const frac = (i + 1) / (ball.trail.length + 1);
        ctx.fillStyle = `rgba(248, 250, 252, ${(frac * 0.24).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, BALL_RADIUS * (0.45 + frac * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, BALL_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    }

    // 10. Subtle serve prompt when ball rests on bar during active play
    if (
      phaseRef.current === 'PLAYING' &&
      ballsRef.current.some((b) => b.stuck) &&
      levelBannerMsRef.current <= 0
    ) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.font = '500 12px system-ui, -apple-system, sans-serif';
      ctx.fillText('Press OK to launch', CANVAS_WIDTH / 2, CANVAS_HEIGHT - 56);
    }

    // 11. Subtle level transition banner
    if (phaseRef.current === 'PLAYING' && levelBannerMsRef.current > 0) {
      const alpha = Math.min(1, levelBannerMsRef.current / 350);
      ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.9).toFixed(3)})`;
      ctx.font = '300 26px system-ui, -apple-system, sans-serif';
      ctx.fillText(`Level ${levelRef.current}`, CANVAS_WIDTH / 2, CANVAS_HEIGHT * 0.56);
    }

    // 12. Subtle power-up pickup note near bottom center
    if (phaseRef.current === 'PLAYING' && toastMsRef.current > 0 && toastTextRef.current) {
      const alpha = Math.min(1, toastMsRef.current / 320);
      ctx.fillStyle = `rgba(248, 250, 252, ${(alpha * 0.78).toFixed(3)})`;
      ctx.font = '500 12px system-ui, -apple-system, sans-serif';
      ctx.fillText(toastTextRef.current, CANVAS_WIDTH / 2, CANVAS_HEIGHT - 44);
    }
  }, []);

  const blurNameInputClean = useCallback(() => {
    const el = nameInputRef.current;
    if (!el) return;
    armTextInputBorderOnly(el);
    if (document.activeElement === el) {
      el.blur();
    }
  }, []);

  const resetToReady = useCallback(() => {
    clearHoldFlags();
    scoreRef.current = 0;
    livesRef.current = INITIAL_LIVES;
    slowRemainingMsRef.current = 0;
    wideRemainingMsRef.current = 0;
    slowSecRef.current = 0;
    wideSecRef.current = 0;
    levelBannerMsRef.current = 0;
    toastMsRef.current = 0;
    toastTextRef.current = null;
    setScore(0);
    setLives(INITIAL_LIVES);
    setSlowSec(0);
    setWideSec(0);
    loadLevel(1, false);
    phaseRef.current = 'READY';
    setPhase('READY');
    renderFrame(performance.now());
  }, [clearHoldFlags, loadLevel, renderFrame]);

  const startRun = useCallback(() => {
    blurNameInputClean();
    clearHoldFlags();
    setLastRunNote(null);
    scoreRef.current = 0;
    livesRef.current = INITIAL_LIVES;
    slowRemainingMsRef.current = 0;
    wideRemainingMsRef.current = 0;
    slowSecRef.current = 0;
    wideSecRef.current = 0;
    toastMsRef.current = 0;
    toastTextRef.current = null;
    setScore(0);
    setLives(INITIAL_LIVES);
    setSlowSec(0);
    setWideSec(0);
    loadLevel(1, true);
    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    startLoopRef.current();
  }, [blurNameInputClean, clearHoldFlags, loadLevel]);

  const enterNameEntry = useCallback(
    (finalScore: number) => {
      clearHoldFlags();
      phaseRef.current = 'NAME_ENTRY';
      const names = getArcadeRecentNames();
      setRecentNames(names);
      recentNamesRef.current = names;
      setPlayerName('');
      playerNameRef.current = '';
      setLastRunScore(finalScore);
      setNameFocus(
        names.length > 0 ? { kind: 'quick', index: 0 } : { kind: 'input' }
      );
      setPhase('NAME_ENTRY');
    },
    [clearHoldFlags]
  );

  const commitScoreWithName = useCallback(
    (rawName: string) => {
      const finalScore = scoreRef.current;
      const cleanName = sanitizePlayerName(rawName) || 'Player';
      blurNameInputClean();
      const result = recordArcadeScore('block-breaker', cleanName, finalScore);
      setRecord(result.record);
      setRecentNames(result.recentNames);
      recentNamesRef.current = result.recentNames;
      setLastRunScore(finalScore);
      setLastRunNote(
        result.isNewTopScore
          ? `Saved · New #1 by ${cleanName}`
          : `Saved as ${cleanName}`
      );
      setReadyFocus('start');
      resetToReady();
      onScoreSavedRef.current?.(result.record);
    },
    [blurNameInputClean, resetToReady]
  );

  const skipScoreRecording = useCallback(() => {
    const finalScore = scoreRef.current;
    blurNameInputClean();
    setLastRunScore(finalScore);
    setLastRunNote('Skipped · Not added to leaderboard');
    setReadyFocus('start');
    resetToReady();
  }, [blurNameInputClean, resetToReady]);

  const applyPowerUp = useCallback(
    (kind: PowerUpKind) => {
      toastTextRef.current = POWERUP_LABELS[kind];
      toastMsRef.current = 1200;

      if (kind === 'extra-ball') {
        const balls = ballsRef.current;
        if (balls.length < MAX_ACTIVE_BALLS && balls.length > 0) {
          const source = balls[0];
          const speed = getCurrentTargetSpeed();
          const baseAngle = source.stuck
            ? -Math.PI / 2
            : Math.atan2(source.vy, source.vx);
          const offset = Math.random() < 0.5 ? 0.36 : -0.36;
          const nextAngle = baseAngle + offset;
          const extra: Ball = {
            x: source.x,
            y: source.y,
            vx: Math.cos(nextAngle) * speed,
            vy: Math.sin(nextAngle) * speed,
            stuck: false,
            trail: [],
          };
          normalizeBallSpeed(extra, speed);
          balls.push(extra);
        }
        return;
      }

      if (kind === 'slow') {
        slowRemainingMsRef.current = SLOW_DURATION_MS;
        const nextSpeed = getCurrentTargetSpeed();
        for (const ball of ballsRef.current) {
          normalizeBallSpeed(ball, nextSpeed);
        }
        return;
      }

      if (kind === 'wide') {
        wideRemainingMsRef.current = WIDE_DURATION_MS;
        return;
      }

      if (kind === 'extra-life') {
        livesRef.current += 1;
        setLives(livesRef.current);
      }
    },
    [getCurrentTargetSpeed, normalizeBallSpeed]
  );

  const nudgePaddle = useCallback((dir: 'left' | 'right', deltaPx: number) => {
    const minX = 6;
    const maxX = CANVAS_WIDTH - paddleWRef.current - 6;
    const prevX = paddleXRef.current;
    const nextX = Math.max(
      minX,
      Math.min(maxX, prevX + (dir === 'left' ? -deltaPx : deltaPx))
    );
    const moved = nextX - prevX;
    paddleXRef.current = nextX;
    if (moved !== 0) {
      for (const ball of ballsRef.current) {
        if (ball.stuck) {
          ball.x += moved;
        }
      }
    }
  }, []);

  const handleDirection = useCallback(
    (dir: ArcadeDirection) => {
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
          const isHeld =
            dir === 'left'
              ? kbLeftHeldRef.current || hwLeftHeldUntilRef.current > performance.now()
              : kbRightHeldRef.current || hwRightHeldUntilRef.current > performance.now();
          // Give quick taps a crisp immediate nudge without double-jumping during smooth hold
          if (!isHeld) {
            nudgePaddle(dir, PADDLE_TAP_NUDGE_PX);
          }
        } else if (dir === 'up') {
          launchStuckBalls();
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
    [nudgePaddle, launchStuckBalls]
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
    lastFrameMsRef.current = performance.now();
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
      launchStuckBalls();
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
  }, [startRun, launchStuckBalls, commitScoreWithName, skipScoreRecording, handlePauseSelect]);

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

  // Smooth hold-to-slide tracking for both keyboard & native Android TV remote
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPausedRef.current || phaseRef.current !== 'PLAYING') return;
      const dir = mapHorizontalKey(e);
      if (dir === 'left') kbLeftHeldRef.current = true;
      if (dir === 'right') kbRightHeldRef.current = true;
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
  }, [clearHoldFlags]);

  // Main lightweight rAF simulation loop with clean unmount teardown
  useEffect(() => {
    resetToReady();
    lastFrameMsRef.current = performance.now();

    const stepPlaying = (deltaMs: number, nowMs: number) => {
      const dtSec = deltaMs / 1000;

      // Power-up timers
      if (slowRemainingMsRef.current > 0) {
        slowRemainingMsRef.current = Math.max(
          0,
          slowRemainingMsRef.current - deltaMs
        );
        if (slowRemainingMsRef.current === 0) {
          const targetSpeed = getCurrentTargetSpeed();
          for (const ball of ballsRef.current) {
            normalizeBallSpeed(ball, targetSpeed);
          }
        }
      }
      if (wideRemainingMsRef.current > 0) {
        wideRemainingMsRef.current = Math.max(
          0,
          wideRemainingMsRef.current - deltaMs
        );
      }

      const nextSlowSec = Math.ceil(slowRemainingMsRef.current / 1000);
      if (nextSlowSec !== slowSecRef.current) {
        slowSecRef.current = nextSlowSec;
        setSlowSec(nextSlowSec);
      }
      const nextWideSec = Math.ceil(wideRemainingMsRef.current / 1000);
      if (nextWideSec !== wideSecRef.current) {
        wideSecRef.current = nextWideSec;
        setWideSec(nextWideSec);
      }

      if (levelBannerMsRef.current > 0) {
        levelBannerMsRef.current = Math.max(0, levelBannerMsRef.current - deltaMs);
      }
      if (toastMsRef.current > 0) {
        toastMsRef.current = Math.max(0, toastMsRef.current - deltaMs);
      }

      // Smoothly interpolate paddle width when Wide Bar toggles
      const desiredW =
        wideRemainingMsRef.current > 0
          ? WIDE_PADDLE_WIDTH
          : NORMAL_PADDLE_WIDTH;
      if (Math.abs(paddleWRef.current - desiredW) > 0.2) {
        const prevW = paddleWRef.current;
        const center = paddleXRef.current + prevW / 2;
        const lerp = Math.min(1, dtSec * 12);
        paddleWRef.current = prevW + (desiredW - prevW) * lerp;
        paddleXRef.current = Math.max(
          6,
          Math.min(
            CANVAS_WIDTH - paddleWRef.current - 6,
            center - paddleWRef.current / 2
          )
        );
      } else {
        paddleWRef.current = desiredW;
      }

      // Smooth accelerating paddle sliding while Left/Right is held until hitting a wall
      const movingLeft =
        kbLeftHeldRef.current || hwLeftHeldUntilRef.current > nowMs;
      const movingRight =
        kbRightHeldRef.current || hwRightHeldUntilRef.current > nowMs;
      if (movingLeft !== movingRight) {
        const activeDir: 'left' | 'right' = movingLeft ? 'left' : 'right';
        if (holdDirRef.current !== activeDir) {
          holdDirRef.current = activeDir;
          holdDurationMsRef.current = 0;
        } else {
          holdDurationMsRef.current += deltaMs;
        }
        const t = Math.min(1, holdDurationMsRef.current / PADDLE_ACCEL_RAMP_MS);
        const speed =
          PADDLE_MIN_SPEED_PX_PER_SEC +
          (PADDLE_MAX_SPEED_PX_PER_SEC - PADDLE_MIN_SPEED_PX_PER_SEC) * (t * t);
        nudgePaddle(activeDir, speed * dtSec);
      } else {
        holdDirRef.current = null;
        holdDurationMsRef.current = 0;
      }

      // Update dissolve effects & shards
      for (let i = ghostsRef.current.length - 1; i >= 0; i--) {
        ghostsRef.current[i].age += deltaMs;
        if (ghostsRef.current[i].age >= ghostsRef.current[i].duration) {
          ghostsRef.current.splice(i, 1);
        }
      }
      for (let i = shardsRef.current.length - 1; i >= 0; i--) {
        const s = shardsRef.current[i];
        s.age += deltaMs;
        s.x += s.vx * dtSec;
        s.y += s.vy * dtSec;
        s.vy += 180 * dtSec; // light gravity
        if (s.age >= s.duration) {
          shardsRef.current.splice(i, 1);
        }
      }

      // Update falling power-ups & catch check
      const pw = paddleWRef.current;
      const px = paddleXRef.current;
      for (let i = powerUpsRef.current.length - 1; i >= 0; i--) {
        const drop = powerUpsRef.current[i];
        drop.y += drop.vy * dtSec;
        const caughtX =
          drop.x + POWERUP_HALF_W >= px && drop.x - POWERUP_HALF_W <= px + pw;
        const caughtY =
          drop.y + POWERUP_HALF_H >= PADDLE_Y &&
          drop.y - POWERUP_HALF_H <= PADDLE_Y + PADDLE_HEIGHT;
        if (caughtX && caughtY) {
          powerUpsRef.current.splice(i, 1);
          applyPowerUp(drop.kind);
          continue;
        }
        if (drop.y - POWERUP_HALF_H > CANVAS_HEIGHT) {
          powerUpsRef.current.splice(i, 1);
        }
      }

      // Update balls using fixed sub-steps to prevent tunneling
      const targetSpeed = getCurrentTargetSpeed();
      let levelCleared = false;
      for (let bIdx = ballsRef.current.length - 1; bIdx >= 0; bIdx--) {
        const ball = ballsRef.current[bIdx];
        if (ball.stuck) {
          ball.x = paddleXRef.current + paddleWRef.current / 2;
          ball.y = PADDLE_Y - BALL_RADIUS - 1;
          ball.trail = [];
          continue;
        }

        // Save short velocity trail
        ball.trail.push({ x: ball.x, y: ball.y });
        if (ball.trail.length > 4) {
          ball.trail.shift();
        }

        const totalDist = Math.hypot(ball.vx * dtSec, ball.vy * dtSec);
        const steps = Math.max(1, Math.ceil(totalDist / MAX_SUBSTEP_DIST));
        const subDt = dtSec / steps;
        let droppedOut = false;

        for (let step = 0; step < steps; step++) {
          ball.x += ball.vx * subDt;
          ball.y += ball.vy * subDt;

          // Left / right solid walls
          if (ball.x - BALL_RADIUS < 2) {
            ball.x = 2 + BALL_RADIUS;
            ball.vx = Math.abs(ball.vx);
          } else if (ball.x + BALL_RADIUS > CANVAS_WIDTH - 2) {
            ball.x = CANVAS_WIDTH - 2 - BALL_RADIUS;
            ball.vx = -Math.abs(ball.vx);
          }

          // Top solid wall
          if (ball.y - BALL_RADIUS < 2) {
            ball.y = 2 + BALL_RADIUS;
            ball.vy = Math.abs(ball.vy);
          }

          // Open bottom edge
          if (ball.y - BALL_RADIUS > CANVAS_HEIGHT) {
            droppedOut = true;
            break;
          }

          // Paddle collision with aim control across bar width
          if (
            ball.vy > 0 &&
            ball.y + BALL_RADIUS >= PADDLE_Y &&
            ball.y - BALL_RADIUS <= PADDLE_Y + PADDLE_HEIGHT &&
            ball.x + BALL_RADIUS >= paddleXRef.current &&
            ball.x - BALL_RADIUS <= paddleXRef.current + paddleWRef.current
          ) {
            ball.y = PADDLE_Y - BALL_RADIUS;
            const hitRatio =
              (ball.x - (paddleXRef.current + paddleWRef.current / 2)) /
              (paddleWRef.current / 2);
            const clamped = Math.max(-0.92, Math.min(0.92, hitRatio));
            const maxAngle = (62 * Math.PI) / 180;
            const angle = -Math.PI / 2 + clamped * maxAngle;
            const speed = getCurrentTargetSpeed();
            ball.vx = Math.cos(angle) * speed;
            ball.vy = Math.sin(angle) * speed;
            continue;
          }

          // Block collision
          for (const block of blocksRef.current) {
            if (!block.alive) continue;
            const nearestX = Math.max(
              block.x,
              Math.min(ball.x, block.x + block.w)
            );
            const nearestY = Math.max(
              block.y,
              Math.min(ball.y, block.y + block.h)
            );
            const dx = ball.x - nearestX;
            const dy = ball.y - nearestY;
            if (dx * dx + dy * dy > BALL_RADIUS * BALL_RADIUS) continue;

            // Determine bounce axis cleanly
            const overlapLeft = ball.x + BALL_RADIUS - block.x;
            const overlapRight = block.x + block.w - (ball.x - BALL_RADIUS);
            const overlapTop = ball.y + BALL_RADIUS - block.y;
            const overlapBottom = block.y + block.h - (ball.y - BALL_RADIUS);
            const minOverlapX = Math.min(overlapLeft, overlapRight);
            const minOverlapY = Math.min(overlapTop, overlapBottom);
            if (minOverlapX < minOverlapY) {
              ball.vx = -ball.vx;
            } else {
              ball.vy = -ball.vy;
            }

            block.hp -= 1;
            if (block.hp <= 0) {
              block.alive = false;
              blocksBrokenThisLevelRef.current += 1;
              scoreRef.current += 10 * levelRef.current;
              setScore(scoreRef.current);
              spawnBlockDissolve(block);
              if (Math.random() < POWERUP_DROP_CHANCE) {
                powerUpsRef.current.push({
                  kind: pickRandomPowerUpKind(),
                  x: block.x + block.w / 2,
                  y: block.y + block.h / 2,
                  vy: POWERUP_FALL_SPEED,
                });
              }
            } else {
              scoreRef.current += 5;
              setScore(scoreRef.current);
            }

            normalizeBallSpeed(ball, getCurrentTargetSpeed());
            break;
          }
        }

        if (droppedOut) {
          ballsRef.current.splice(bIdx, 1);
        } else {
          normalizeBallSpeed(ball, targetSpeed);
        }
      }

      // Check if all blocks are cleared -> advance level
      if (blocksRef.current.every((b) => !b.alive)) {
        levelCleared = true;
      }

      if (levelCleared) {
        scoreRef.current += 50 * levelRef.current;
        setScore(scoreRef.current);
        loadLevel(levelRef.current + 1, true);
        return;
      }

      // Check if all active balls dropped out
      if (ballsRef.current.length === 0) {
        const remainingLives = livesRef.current - 1;
        livesRef.current = remainingLives;
        setLives(remainingLives);
        if (remainingLives <= 0) {
          enterNameEntry(scoreRef.current);
          return;
        }
        powerUpsRef.current = [];
        ballsRef.current = [createServedBall()];
      }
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
      const rawDelta = nowMs - lastFrameMsRef.current;
      lastFrameMsRef.current = nowMs;
      const deltaMs =
        rawDelta > 0 ? Math.min(rawDelta, MAX_FRAME_DELTA_MS) : 0;

      if (phaseRef.current === 'PLAYING') {
        stepPlaying(deltaMs, nowMs);
      }

      renderFrame(nowMs);
      if (!isHiddenRef.current && !isPausedRef.current) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };

    const startLoop = () => {
      if (isHiddenRef.current || isPausedRef.current) return;
      if (rafIdRef.current !== null) return;
      lastFrameMsRef.current = performance.now();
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
      ballsRef.current = [];
      blocksRef.current = [];
      powerUpsRef.current = [];
      ghostsRef.current = [];
      shardsRef.current = [];
      toastTextRef.current = null;
    };
  }, [
    resetToReady,
    renderFrame,
    getCurrentTargetSpeed,
    normalizeBallSpeed,
    nudgePaddle,
    clearHoldFlags,
    openPause,
    spawnBlockDissolve,
    applyPowerUp,
    loadLevel,
    createServedBall,
    enterNameEntry,
  ]);

  return (
    <div className="tv-surface relative flex w-full max-w-[760px] flex-col gap-4 rounded-3xl border border-white/15 bg-[#0A0D13]/92 p-5 text-white shadow-2xl backdrop-blur-2xl sm:p-6">
      {/* Header HUD (zero pills) */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-lg font-medium tracking-tight text-white sm:text-xl">
            Block Breaker
          </h2>
          <span className="text-xs text-white/50 tabular-nums sm:text-sm">
            Lvl {level} · Lives {lives}
          </span>
          {(slowSec > 0 || wideSec > 0) && (
            <span className="text-xs text-white/75 tabular-nums">
              {[
                slowSec > 0 ? `Slow ${slowSec}s` : null,
                wideSec > 0 ? `Wide ${wideSec}s` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </div>

        <div className="flex items-baseline gap-5 text-sm tabular-nums">
          <span className="text-white/60">
            Score{' '}
            <strong className="ml-1 font-medium text-white">{score}</strong>
          </span>
          <span className="text-white/60">
            Best{' '}
            <strong className="ml-1 font-medium text-white">{highScore}</strong>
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
        className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/15 bg-[#07080A]"
        onClick={() => {
          if (!isPausedRef.current && phaseRef.current === 'PLAYING') {
            launchStuckBalls();
          }
        }}
      >
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="block h-full w-full"
        />

        {/* READY (Start) Screen with Full Block Breaker Leaderboard */}
        {phase === 'READY' && (
          <div className="absolute inset-0 flex flex-col justify-between gap-3 bg-[#07080A]/86 p-4 sm:flex-row sm:items-stretch sm:gap-5 sm:p-5">
            <div className="flex flex-1 flex-col justify-center gap-3">
              <div>
                <p className="font-display text-2xl font-light tracking-tight text-white sm:text-3xl">
                  Block Breaker
                </p>
                <p className="mt-1 text-xs text-white/60 sm:text-sm">
                  Hold Left / Right to slide bar · OK launch · 3 lives
                </p>
                <p className="mt-1 text-xs text-white/45">
                  Drops: +B extra ball · SL slow · WD wide bar · +L life
                </p>
                {lastRunScore !== null && (
                  <p className="mt-2 text-xs text-white/75 tabular-nums sm:text-sm">
                    Last run: {lastRunScore}
                    {lastRunNote ? ` · ${lastRunNote}` : ''}
                  </p>
                )}
              </div>

              <button
                type="button"
                tabIndex={-1}
                onClick={startRun}
                className={`min-h-[44px] w-full max-w-[200px] rounded-xl border px-5 text-sm font-medium transition-colors focus-visible:outline-none ${
                  readyFocus === 'start'
                    ? 'border-white/85 bg-white/20 text-white'
                    : 'border-white/25 bg-white/10 text-white/80 hover:bg-white/18'
                }`}
              >
                Start
              </button>
            </div>

            <div className="flex min-h-0 w-full flex-col border-t border-white/12 pt-3 sm:w-[270px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-xs font-medium tracking-wide text-white/75 uppercase">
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
                              ? 'font-semibold text-white'
                              : 'text-white/45'
                          }`}
                        >
                          {idx + 1}.
                        </span>
                        <span
                          className={`truncate ${
                            idx === 0
                              ? 'font-medium text-white'
                              : 'text-white/80'
                          }`}
                        >
                          {entry.name}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 font-medium ${
                          idx === 0 ? 'text-white' : 'text-white/70'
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

        {/* NAME_ENTRY Screen (Shown after losing all lives, TV-safe) */}
        {phase === 'NAME_ENTRY' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3.5 overflow-y-auto bg-[#07080A]/88 px-5 py-4">
            <div className="text-center">
              <p className="font-display text-xl font-light tracking-tight text-white sm:text-2xl">
                Run Over · <span className="tabular-nums">{score}</span>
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
                          ? 'border-white/90 bg-white/24 text-white'
                          : 'border-white/18 bg-white/8 text-white/85 hover:bg-white/16'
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
                    ? 'border-white/90 ring-1 ring-white/40'
                    : 'border-white/20'
                }`}
              />
              <button
                type="submit"
                tabIndex={-1}
                onFocus={() => setNameFocus({ kind: 'save' })}
                className={`min-h-[44px] rounded-xl border px-5 text-sm font-medium transition-colors ${
                  nameFocus.kind === 'save'
                    ? 'border-white/90 bg-white/24 text-white'
                    : 'border-white/25 bg-white/12 text-white/85 hover:bg-white/20'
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
                    ? 'border-white/85 bg-white/18 text-white'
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
            ? 'Left / Right slide · OK launch'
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
              ? 'border-white/85 bg-white/18 text-white'
              : 'border-transparent text-white/75 hover:bg-white/10 hover:text-white'
          }`}
        >
          Back
        </button>
      </div>
      {isPaused && (
        <ArcadePauseOverlay
          title="Block Breaker"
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

BlockBreakerOverlay.displayName = 'BlockBreakerOverlay';
