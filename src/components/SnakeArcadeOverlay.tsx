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

export type SnakeDirection = 'up' | 'down' | 'left' | 'right';
export type SnakeVariant = 'snake-one' | 'snake-two';
type SnakePhase = 'READY' | 'PLAYING' | 'NAME_ENTRY';
type SnakePowerUpKind = 'slow' | 'double' | 'trim';

export interface SnakeArcadeHandle {
  handleDirection: (dir: SnakeDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface SnakeArcadeOverlayProps {
  variant?: SnakeVariant;
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

interface GridPoint {
  x: number;
  y: number;
}

interface SnakePowerUp {
  kind: SnakePowerUpKind;
  x: number;
  y: number;
  remainingMs: number;
}

interface SnakeVariantConfig {
  gameId: 'snake-one' | 'snake';
  title: string;
  subtitle: string;
  startHint: string;
  wrapWalls: boolean;
  hasPowerUps: boolean;
  baseStepMs: number;
  stepSpeedupMs: number;
  minStepMs: number;
}

const SNAKE_VARIANTS: Record<SnakeVariant, SnakeVariantConfig> = {
  'snake-one': {
    gameId: 'snake-one',
    title: 'Snake One',
    subtitle: 'Wrapping walls',
    startHint: 'D-pad to steer · Edges wrap to the opposite side',
    wrapWalls: true,
    hasPowerUps: false,
    baseStepMs: 185,
    stepSpeedupMs: 1.5,
    minStepMs: 105,
  },
  'snake-two': {
    gameId: 'snake',
    title: 'Snake Two',
    subtitle: 'Solid walls',
    startHint: 'D-pad to steer · Solid walls · SL, 2X & -T power-ups',
    wrapWalls: false,
    hasPowerUps: true,
    baseStepMs: 145,
    stepSpeedupMs: 3,
    minStepMs: 70,
  },
};

// Modest 16:9 internal canvas resolution aligned to exact whole-pixel 20px cells
const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 360;
const CELL_SIZE = 20;
const GRID_COLS = CANVAS_WIDTH / CELL_SIZE; // 32
const GRID_ROWS = CANVAS_HEIGHT / CELL_SIZE; // 18

const MAX_FRAME_DELTA_MS = 100;
const MAX_DIRECTION_QUEUE = 2;

// Snake Two power-up tuning
const POWER_UP_LIFETIME_MS = 10000;
const POWER_UP_BLINK_MS = 2500;
const POWER_UP_SPAWN_CHANCE_ON_FOOD = 0.28;
const POWER_UP_COOLDOWN_MS = 6500;
const SLOW_DURATION_MS = 7000;
const SLOW_STEP_MULTIPLIER = 1.45;
const DOUBLE_DURATION_MS = 8000;
const TRIM_SEGMENTS = 4;
const MIN_SNAKE_LENGTH = 4;
const TRIM_NOTICE_MS = 2200;

const POWER_UP_LABELS: Record<SnakePowerUpKind, string> = {
  slow: 'SL',
  double: '2X',
  trim: '-T',
};

const DIR_VECTORS: Record<SnakeDirection, GridPoint> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

function isOpposite(a: SnakeDirection, b: SnakeDirection): boolean {
  return (
    (a === 'up' && b === 'down') ||
    (a === 'down' && b === 'up') ||
    (a === 'left' && b === 'right') ||
    (a === 'right' && b === 'left')
  );
}

function createInitialSnake(): GridPoint[] {
  const midX = Math.floor(GRID_COLS / 2);
  const midY = Math.floor(GRID_ROWS / 2);
  return [
    { x: midX + 1, y: midY },
    { x: midX, y: midY },
    { x: midX - 1, y: midY },
    { x: midX - 2, y: midY },
  ];
}

function findFreeCell(
  snake: GridPoint[],
  extraOccupied?: GridPoint | null
): GridPoint | null {
  const occupied = new Set(snake.map((seg) => seg.y * GRID_COLS + seg.x));
  if (extraOccupied) {
    occupied.add(extraOccupied.y * GRID_COLS + extraOccupied.x);
  }
  const totalCells = GRID_COLS * GRID_ROWS;
  if (occupied.size >= totalCells) {
    return null;
  }
  for (let attempt = 0; attempt < 48; attempt++) {
    const x = Math.floor(Math.random() * GRID_COLS);
    const y = Math.floor(Math.random() * GRID_ROWS);
    if (!occupied.has(y * GRID_COLS + x)) {
      return { x, y };
    }
  }
  const freeIndex = Math.floor(Math.random() * (totalCells - occupied.size));
  let seenFree = 0;
  for (let idx = 0; idx < totalCells; idx++) {
    if (!occupied.has(idx)) {
      if (seenFree === freeIndex) {
        return { x: idx % GRID_COLS, y: Math.floor(idx / GRID_COLS) };
      }
      seenFree++;
    }
  }
  return null;
}

function spawnFood(
  snake: GridPoint[],
  avoid?: GridPoint | null
): GridPoint {
  return findFreeCell(snake, avoid) ?? { x: 0, y: 0 };
}

function pickPowerUpKind(snakeLength: number): SnakePowerUpKind {
  // Gently avoid offering Trim Tail when snake is already near minimum length
  if (snakeLength <= MIN_SNAKE_LENGTH + 1) {
    return Math.random() < 0.5 ? 'slow' : 'double';
  }
  const r = Math.random();
  if (r < 0.34) return 'slow';
  if (r < 0.68) return 'double';
  return 'trim';
}

function spawnPowerUp(
  snake: GridPoint[],
  food: GridPoint
): SnakePowerUp | null {
  const cell = findFreeCell(snake, food);
  if (!cell) return null;
  return {
    kind: pickPowerUpKind(snake.length),
    x: cell.x,
    y: cell.y,
    remainingMs: POWER_UP_LIFETIME_MS,
  };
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

type NameEntryFocus =
  | { kind: 'quick'; index: number }
  | { kind: 'input' }
  | { kind: 'save' }
  | { kind: 'skip' };

export const SnakeArcadeOverlay = forwardRef<
  SnakeArcadeHandle,
  SnakeArcadeOverlayProps
>(({ variant = 'snake-two', onBackToArcade, onScoreSaved }, ref) => {
  const config = SNAKE_VARIANTS[variant];
  const configRef = useRef(config);
  configRef.current = config;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const isHiddenRef = useRef<boolean>(
    typeof document !== 'undefined' && document.visibilityState === 'hidden'
  );
  const startLoopRef = useRef<() => void>(() => {});

  // All mutable game-loop state stays in refs (never ticking React per frame)
  const phaseRef = useRef<SnakePhase>('READY');
  const isPausedRef = useRef<boolean>(false);
  const pauseFocusRef = useRef<number>(0);
  const snakeRef = useRef<GridPoint[]>(createInitialSnake());
  const dirRef = useRef<SnakeDirection>('right');
  const dirQueueRef = useRef<SnakeDirection[]>([]);
  const foodRef = useRef<GridPoint>(spawnFood(snakeRef.current));
  const powerUpRef = useRef<SnakePowerUp | null>(null);
  const powerUpCooldownMsRef = useRef<number>(POWER_UP_COOLDOWN_MS);
  const slowRemainingMsRef = useRef<number>(0);
  const doubleRemainingMsRef = useRef<number>(0);
  const trimNoticeMsRef = useRef<number>(0);
  const trimNoticeTextRef = useRef<string | null>(null);
  const scoreRef = useRef<number>(0);
  const accumulatorMsRef = useRef<number>(0);
  const hudEffectsCacheRef = useRef<{
    slowSec: number;
    doubleSec: number;
    trimNote: string | null;
  }>({ slowSec: 0, doubleSec: 0, trimNote: null });
  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  const [phase, setPhase] = useState<SnakePhase>('READY');
  const [score, setScore] = useState<number>(0);
  const [slowSec, setSlowSec] = useState<number>(0);
  const [doubleSec, setDoubleSec] = useState<number>(0);
  const [trimNote, setTrimNote] = useState<string | null>(null);
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord(config.gameId)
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

  const syncEffectsHud = useCallback((force = false) => {
    const nextSlow =
      slowRemainingMsRef.current > 0
        ? Math.ceil(slowRemainingMsRef.current / 1000)
        : 0;
    const nextDouble =
      doubleRemainingMsRef.current > 0
        ? Math.ceil(doubleRemainingMsRef.current / 1000)
        : 0;
    const nextTrim =
      trimNoticeMsRef.current > 0 ? trimNoticeTextRef.current : null;
    const cache = hudEffectsCacheRef.current;

    if (force || cache.slowSec !== nextSlow) {
      cache.slowSec = nextSlow;
      setSlowSec(nextSlow);
    }
    if (force || cache.doubleSec !== nextDouble) {
      cache.doubleSec = nextDouble;
      setDoubleSec(nextDouble);
    }
    if (force || cache.trimNote !== nextTrim) {
      cache.trimNote = nextTrim;
      setTrimNote(nextTrim);
    }
  }, []);

  const renderFrame = useCallback((nowMs: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Arena surface (monochrome glass charcoal)
    ctx.fillStyle = '#07080A';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // 2. Subtle hairline dot matrix at grid intersections
    ctx.fillStyle = 'rgba(255, 255, 255, 0.065)';
    for (let gx = 1; gx < GRID_COLS; gx++) {
      const px = gx * CELL_SIZE;
      for (let gy = 1; gy < GRID_ROWS; gy++) {
        ctx.fillRect(px - 0.5, gy * CELL_SIZE - 0.5, 1, 1);
      }
    }

    // 3. Soft pulsing monochrome food beacon
    const food = foodRef.current;
    const fx = food.x * CELL_SIZE + CELL_SIZE / 2;
    const fy = food.y * CELL_SIZE + CELL_SIZE / 2;
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006);
    const outerRadius = 6.2 + pulse * 1.6;
    ctx.strokeStyle = `rgba(248, 250, 252, ${0.42 + pulse * 0.35})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(fx, fy, outerRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // 3b. Snake Two power-up diamond pickup (SL, 2X, -T)
    const powerUp = powerUpRef.current;
    if (powerUp && configRef.current.hasPowerUps) {
      const expiring = powerUp.remainingMs <= POWER_UP_BLINK_MS;
      const blinkVisible =
        !expiring || Math.floor(powerUp.remainingMs / 170) % 2 === 0;
      if (blinkVisible) {
        const px = powerUp.x * CELL_SIZE + CELL_SIZE / 2;
        const py = powerUp.y * CELL_SIZE + CELL_SIZE / 2;
        const dPulse = 0.5 + 0.5 * Math.sin(nowMs * 0.009);
        const r = 8.4 + dPulse * 1.1;

        ctx.save();
        ctx.fillStyle = 'rgba(7, 8, 10, 0.92)';
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.72 + dPulse * 0.28})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(px, py - r);
        ctx.lineTo(px + r, py);
        ctx.lineTo(px, py + r);
        ctx.lineTo(px - r, py);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 8px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(POWER_UP_LABELS[powerUp.kind], px, py + 0.5);
        ctx.restore();
      }
    }

    // 4. Snake body segments (crisp white head tapering to cool silver tail)
    const snake = snakeRef.current;
    const count = snake.length;
    const pad = 2;
    const size = CELL_SIZE - pad * 2;
    const alive = phaseRef.current !== 'NAME_ENTRY';

    for (let i = count - 1; i >= 0; i--) {
      const seg = snake[i];
      const t = count > 1 ? i / (count - 1) : 0;
      const alpha = alive ? 0.96 - t * 0.52 : 0.45 - t * 0.22;
      const x = seg.x * CELL_SIZE + pad;
      const y = seg.y * CELL_SIZE + pad;
      const radius = i === 0 ? 5.5 : 4;

      ctx.fillStyle =
        i === 0 && alive
          ? '#FFFFFF'
          : `rgba(226, 232, 240, ${alpha.toFixed(3)})`;
      drawRoundedRect(ctx, x, y, size, size, radius);
      ctx.fill();

      if (i === 0) {
        const d = dirRef.current;
        const cx = seg.x * CELL_SIZE + CELL_SIZE / 2;
        const cy = seg.y * CELL_SIZE + CELL_SIZE / 2;
        const eyeOffsetAlong = 3.2;
        const eyeSpread = 3;
        let e1x = cx;
        let e1y = cy;
        let e2x = cx;
        let e2y = cy;
        if (d === 'right') {
          e1x = cx + eyeOffsetAlong;
          e2x = cx + eyeOffsetAlong;
          e1y = cy - eyeSpread;
          e2y = cy + eyeSpread;
        } else if (d === 'left') {
          e1x = cx - eyeOffsetAlong;
          e2x = cx - eyeOffsetAlong;
          e1y = cy - eyeSpread;
          e2y = cy + eyeSpread;
        } else if (d === 'up') {
          e1y = cy - eyeOffsetAlong;
          e2y = cy - eyeOffsetAlong;
          e1x = cx - eyeSpread;
          e2x = cx + eyeSpread;
        } else {
          e1y = cy + eyeOffsetAlong;
          e2y = cy + eyeOffsetAlong;
          e1x = cx - eyeSpread;
          e2x = cx + eyeSpread;
        }
        ctx.fillStyle = 'rgba(7, 8, 10, 0.85)';
        ctx.fillRect(e1x - 1, e1y - 1, 2, 2);
        ctx.fillRect(e2x - 1, e2y - 1, 2, 2);
      }
    }

    // 5. Wall boundary frame (dashed for wrapping Snake One, solid for Snake Two)
    ctx.save();
    if (configRef.current.wrapWalls) {
      ctx.setLineDash([7, 7]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1.5;
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.lineWidth = 2;
    }
    ctx.strokeRect(1, 1, CANVAS_WIDTH - 2, CANVAS_HEIGHT - 2);
    ctx.restore();
  }, []);

  const resetBoard = useCallback(
    (nextPhase: SnakePhase) => {
      const freshSnake = createInitialSnake();
      snakeRef.current = freshSnake;
      dirRef.current = 'right';
      dirQueueRef.current = [];
      powerUpRef.current = null;
      powerUpCooldownMsRef.current = POWER_UP_COOLDOWN_MS;
      slowRemainingMsRef.current = 0;
      doubleRemainingMsRef.current = 0;
      trimNoticeMsRef.current = 0;
      trimNoticeTextRef.current = null;
      foodRef.current = spawnFood(freshSnake);
      scoreRef.current = 0;
      accumulatorMsRef.current = 0;
      phaseRef.current = nextPhase;
      setPhase(nextPhase);
      setScore(0);
      syncEffectsHud(true);
      renderFrame(performance.now());
    },
    [renderFrame, syncEffectsHud]
  );

  const blurNameInputClean = useCallback(() => {
    const el = nameInputRef.current;
    if (!el) return;
    armTextInputBorderOnly(el);
    if (document.activeElement === el) {
      el.blur();
    }
  }, []);

  const startRun = useCallback(() => {
    blurNameInputClean();
    setLastRunNote(null);
    resetBoard('PLAYING');
    startLoopRef.current();
  }, [blurNameInputClean, resetBoard]);

  const enterNameEntry = useCallback((finalScore: number) => {
    phaseRef.current = 'NAME_ENTRY';
    const names = getArcadeRecentNames();
    setRecentNames(names);
    recentNamesRef.current = names;
    setPlayerName('');
    playerNameRef.current = '';
    setLastRunScore(finalScore);
    setNameFocus(names.length > 0 ? { kind: 'quick', index: 0 } : { kind: 'input' });
    setPhase('NAME_ENTRY');
  }, []);

  const commitScoreWithName = useCallback(
    (rawName: string) => {
      const finalScore = scoreRef.current;
      const cleanName = sanitizePlayerName(rawName) || 'Player';
      blurNameInputClean();
      const result = recordArcadeScore(
        configRef.current.gameId,
        cleanName,
        finalScore
      );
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
      resetBoard('READY');
      onScoreSavedRef.current?.(result.record);
    },
    [blurNameInputClean, resetBoard]
  );

  const skipScoreRecording = useCallback(() => {
    const finalScore = scoreRef.current;
    blurNameInputClean();
    setLastRunScore(finalScore);
    setLastRunNote('Skipped · Not added to leaderboard');
    setReadyFocus('start');
    resetBoard('READY');
  }, [blurNameInputClean, resetBoard]);

  const handleDirection = useCallback((dir: SnakeDirection) => {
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
      const queue = dirQueueRef.current;
      const referenceDir =
        queue.length > 0 ? queue[queue.length - 1] : dirRef.current;
      if (dir === referenceDir || isOpposite(dir, referenceDir)) return;
      if (queue.length < MAX_DIRECTION_QUEUE) {
        queue.push(dir);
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
        } else if (dir === 'down') {
          setNameFocus({ kind: 'save' });
        } else if (dir === 'right') {
          setNameFocus({ kind: 'save' });
        }
        return;
      }

      if (current.kind === 'save') {
        if (dir === 'up') {
          setNameFocus({ kind: 'input' });
        } else if (dir === 'left') {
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
  }, []);

  const exitGame = useCallback(() => {
    isPausedRef.current = false;
    setIsPaused(false);
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
    }
    onBackToArcadeRef.current();
  }, []);

  const openPause = useCallback(() => {
    if (phaseRef.current !== 'PLAYING') return;
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pauseFocusRef.current = 0;
    setPauseFocus(0);
    isPausedRef.current = true;
    setIsPaused(true);
  }, []);

  const closePause = useCallback(() => {
    if (!isPausedRef.current) return;
    isPausedRef.current = false;
    setIsPaused(false);
    lastFrameMsRef.current = performance.now();
    accumulatorMsRef.current = 0;
    startLoopRef.current();
  }, []);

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
  }, [startRun, commitScoreWithName, skipScoreRecording, handlePauseSelect]);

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
    onBackToArcadeRef.current();
  }, [closePause, openPause]);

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

  // Run lightweight rAF loop and clean up fully on unmount
  useEffect(() => {
    resetBoard('READY');
    lastFrameMsRef.current = performance.now();

    const stepSimulation = () => {
      const cfg = configRef.current;
      const queue = dirQueueRef.current;
      if (queue.length > 0) {
        const nextDir = queue.shift()!;
        if (!isOpposite(nextDir, dirRef.current)) {
          dirRef.current = nextDir;
        }
      }

      const snake = snakeRef.current;
      const head = snake[0];
      const vec = DIR_VECTORS[dirRef.current];
      let nextX = head.x + vec.x;
      let nextY = head.y + vec.y;

      if (cfg.wrapWalls) {
        // Snake One: wrap cleanly to opposite edge
        if (nextX < 0) nextX = GRID_COLS - 1;
        else if (nextX >= GRID_COLS) nextX = 0;
        if (nextY < 0) nextY = GRID_ROWS - 1;
        else if (nextY >= GRID_ROWS) nextY = 0;
      } else if (
        nextX < 0 ||
        nextX >= GRID_COLS ||
        nextY < 0 ||
        nextY >= GRID_ROWS
      ) {
        // Snake Two: solid walls end the run immediately
        enterNameEntry(scoreRef.current);
        return;
      }

      const nextHead: GridPoint = { x: nextX, y: nextY };
      const food = foodRef.current;
      const willEat = nextHead.x === food.x && nextHead.y === food.y;

      // Exclude current tail when not growing so chasing the tail is fair
      const collisionLimit = willEat ? snake.length : snake.length - 1;
      for (let i = 0; i < collisionLimit; i++) {
        if (snake[i].x === nextHead.x && snake[i].y === nextHead.y) {
          enterNameEntry(scoreRef.current);
          return;
        }
      }

      snake.unshift(nextHead);
      if (willEat) {
        const points =
          cfg.hasPowerUps && doubleRemainingMsRef.current > 0 ? 2 : 1;
        const nextScore = scoreRef.current + points;
        scoreRef.current = nextScore;
        setScore(nextScore);
        foodRef.current = spawnFood(snake, powerUpRef.current);

        // Snake Two: chance to spawn a power-up right after eating food
        if (
          cfg.hasPowerUps &&
          !powerUpRef.current &&
          Math.random() < POWER_UP_SPAWN_CHANCE_ON_FOOD
        ) {
          powerUpRef.current = spawnPowerUp(snake, foodRef.current);
          powerUpCooldownMsRef.current = POWER_UP_COOLDOWN_MS;
        }
      } else {
        snake.pop();
      }

      // Snake Two: check power-up pickup collision
      const activePowerUp = powerUpRef.current;
      if (
        cfg.hasPowerUps &&
        activePowerUp &&
        nextHead.x === activePowerUp.x &&
        nextHead.y === activePowerUp.y
      ) {
        const pickedKind = activePowerUp.kind;
        powerUpRef.current = null;
        powerUpCooldownMsRef.current = POWER_UP_COOLDOWN_MS;

        if (pickedKind === 'slow') {
          slowRemainingMsRef.current = SLOW_DURATION_MS;
        } else if (pickedKind === 'double') {
          doubleRemainingMsRef.current = DOUBLE_DURATION_MS;
        } else {
          const removable = Math.min(
            TRIM_SEGMENTS,
            Math.max(0, snake.length - MIN_SNAKE_LENGTH)
          );
          if (removable > 0) {
            snake.splice(snake.length - removable, removable);
          }
          trimNoticeTextRef.current =
            removable > 0 ? `Trimmed -${removable}` : 'Trim';
          trimNoticeMsRef.current = TRIM_NOTICE_MS;
        }
        syncEffectsHud(true);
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
        const cfg = configRef.current;

        if (cfg.hasPowerUps) {
          if (slowRemainingMsRef.current > 0) {
            slowRemainingMsRef.current = Math.max(
              0,
              slowRemainingMsRef.current - deltaMs
            );
          }
          if (doubleRemainingMsRef.current > 0) {
            doubleRemainingMsRef.current = Math.max(
              0,
              doubleRemainingMsRef.current - deltaMs
            );
          }
          if (trimNoticeMsRef.current > 0) {
            trimNoticeMsRef.current = Math.max(
              0,
              trimNoticeMsRef.current - deltaMs
            );
            if (trimNoticeMsRef.current === 0) {
              trimNoticeTextRef.current = null;
            }
          }

          if (powerUpRef.current) {
            powerUpRef.current.remainingMs -= deltaMs;
            if (powerUpRef.current.remainingMs <= 0) {
              powerUpRef.current = null;
              powerUpCooldownMsRef.current = POWER_UP_COOLDOWN_MS;
            }
          } else {
            powerUpCooldownMsRef.current -= deltaMs;
            if (powerUpCooldownMsRef.current <= 0) {
              powerUpRef.current = spawnPowerUp(
                snakeRef.current,
                foodRef.current
              );
              powerUpCooldownMsRef.current = POWER_UP_COOLDOWN_MS;
            }
          }

          syncEffectsHud(false);
        }

        accumulatorMsRef.current += deltaMs;
        let stepMs = Math.max(
          cfg.minStepMs,
          cfg.baseStepMs - scoreRef.current * cfg.stepSpeedupMs
        );
        if (cfg.hasPowerUps && slowRemainingMsRef.current > 0) {
          stepMs *= SLOW_STEP_MULTIPLIER;
        }
        let guardSteps = 0;
        while (
          accumulatorMsRef.current >= stepMs &&
          phaseRef.current === 'PLAYING' &&
          guardSteps < 4
        ) {
          accumulatorMsRef.current -= stepMs;
          stepSimulation();
          guardSteps++;
        }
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
      accumulatorMsRef.current = 0;
      rafIdRef.current = window.requestAnimationFrame(tick);
    };
    startLoopRef.current = startLoop;

    const suspendForBackground = () => {
      isHiddenRef.current = true;
      stopLoop();
      openPause();
    };

    const resumeFromForeground = () => {
      isHiddenRef.current = document.visibilityState === 'hidden';
      if (isHiddenRef.current) {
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
      releaseCanvasRef(canvasRef);
      nameInputRef.current = null;
      snakeRef.current = [];
      dirQueueRef.current = [];
      powerUpRef.current = null;
      hudEffectsCacheRef.current = { slowSec: 0, doubleSec: 0, trimNote: null };
    };
  }, [resetBoard, renderFrame, enterNameEntry, syncEffectsHud, openPause]);

  return (
    <div className="tv-surface relative flex w-full max-w-[760px] flex-col gap-4 rounded-3xl border border-white/15 bg-[#0A0D13]/92 p-5 text-white shadow-2xl backdrop-blur-2xl sm:p-6">
      {/* Header HUD (zero pills) */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-lg font-medium tracking-tight text-white sm:text-xl">
            {config.title}
          </h2>
          <span className="text-xs text-white/45 sm:text-sm">
            {config.subtitle}
          </span>
          {config.hasPowerUps && slowSec > 0 && (
            <span className="text-xs font-medium text-white/85 tabular-nums sm:text-sm">
              SL {slowSec}s
            </span>
          )}
          {config.hasPowerUps && doubleSec > 0 && (
            <span className="text-xs font-medium text-white/85 tabular-nums sm:text-sm">
              2X {doubleSec}s
            </span>
          )}
          {config.hasPowerUps && trimNote && (
            <span className="text-xs font-medium text-white/85 sm:text-sm">
              {trimNote}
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
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/15 bg-[#07080A]">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="block h-full w-full"
        />

        {/* READY (Start) Screen with Full Snake Leaderboard */}
        {phase === 'READY' && (
          <div className="absolute inset-0 flex flex-col justify-between gap-3 bg-[#07080A]/86 p-4 sm:flex-row sm:items-stretch sm:gap-5 sm:p-5">
            <div className="flex flex-1 flex-col justify-center gap-3">
              <div>
                <p className="font-display text-2xl font-light tracking-tight text-white sm:text-3xl">
                  {config.title}
                </p>
                <p className="mt-1 text-xs text-white/60 sm:text-sm">
                  {config.startHint}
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
                            idx === 0 ? 'font-semibold text-white' : 'text-white/45'
                          }`}
                        >
                          {idx + 1}.
                        </span>
                        <span
                          className={`truncate ${
                            idx === 0 ? 'font-medium text-white' : 'text-white/80'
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

        {/* NAME_ENTRY Screen (Shown at the end of every run) */}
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
                onPointerDown={(e) => unlockTextInputOnPointerDown(e.currentTarget)}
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
            ? 'D-pad steer'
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
          title={config.title}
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

SnakeArcadeOverlay.displayName = 'SnakeArcadeOverlay';
