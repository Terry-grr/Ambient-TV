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

export type SnakeDirection = 'up' | 'down' | 'left' | 'right';
type SnakePhase = 'READY' | 'PLAYING' | 'NAME_ENTRY';

export interface SnakeArcadeHandle {
  handleDirection: (dir: SnakeDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
}

interface SnakeArcadeOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

interface GridPoint {
  x: number;
  y: number;
}

// Modest 16:9 internal canvas resolution aligned to exact whole-pixel 20px cells
const CANVAS_WIDTH = 640;
const CANVAS_HEIGHT = 360;
const CELL_SIZE = 20;
const GRID_COLS = CANVAS_WIDTH / CELL_SIZE; // 32
const GRID_ROWS = CANVAS_HEIGHT / CELL_SIZE; // 18

const BASE_STEP_MS = 145;
const STEP_SPEEDUP_MS = 3;
const MIN_STEP_MS = 70;
const MAX_FRAME_DELTA_MS = 100;
const MAX_DIRECTION_QUEUE = 2;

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

function spawnFood(snake: GridPoint[]): GridPoint {
  const occupied = new Set(snake.map((seg) => seg.y * GRID_COLS + seg.x));
  const totalCells = GRID_COLS * GRID_ROWS;
  if (occupied.size >= totalCells) {
    return { x: 0, y: 0 };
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
  return { x: 0, y: 0 };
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
>(({ onBackToArcade, onScoreSaved }, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);

  // All mutable game-loop state stays in refs (never ticking React per frame)
  const phaseRef = useRef<SnakePhase>('READY');
  const snakeRef = useRef<GridPoint[]>(createInitialSnake());
  const dirRef = useRef<SnakeDirection>('right');
  const dirQueueRef = useRef<SnakeDirection[]>([]);
  const foodRef = useRef<GridPoint>(spawnFood(snakeRef.current));
  const scoreRef = useRef<number>(0);
  const accumulatorMsRef = useRef<number>(0);
  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  const [phase, setPhase] = useState<SnakePhase>('READY');
  const [score, setScore] = useState<number>(0);
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord('snake')
  );
  const [recentNames, setRecentNames] = useState<string[]>(() =>
    getArcadeRecentNames()
  );
  const [lastRunScore, setLastRunScore] = useState<number | null>(null);
  const [lastRunNote, setLastRunNote] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string>('');
  const [readyFocus, setReadyFocus] = useState<'start' | 'back'>('start');
  const [nameFocus, setNameFocus] = useState<NameEntryFocus>({ kind: 'input' });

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

    // 5. Crisp solid wall boundary frame
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, CANVAS_WIDTH - 2, CANVAS_HEIGHT - 2);
  }, []);

  const resetBoard = useCallback(
    (nextPhase: SnakePhase) => {
      const freshSnake = createInitialSnake();
      snakeRef.current = freshSnake;
      dirRef.current = 'right';
      dirQueueRef.current = [];
      foodRef.current = spawnFood(freshSnake);
      scoreRef.current = 0;
      accumulatorMsRef.current = 0;
      phaseRef.current = nextPhase;
      setPhase(nextPhase);
      setScore(0);
      renderFrame(performance.now());
    },
    [renderFrame]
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
      const result = recordArcadeScore('snake', cleanName, finalScore);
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

  const handleConfirm = useCallback(() => {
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
  }, [startRun, commitScoreWithName, skipScoreRecording]);

  const handleBack = useCallback(() => {
    const el = nameInputRef.current;
    if (el && isActivelyEditingTextElement(el)) {
      armTextInputBorderOnly(el);
      el.blur();
      return;
    }
    onBackToArcadeRef.current();
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      handleDirection,
      handleConfirm,
      handleBack,
    }),
    [handleDirection, handleConfirm, handleBack]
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
      const nextX = head.x + vec.x;
      const nextY = head.y + vec.y;

      // Solid walls end the game immediately (no wrap-around)
      if (nextX < 0 || nextX >= GRID_COLS || nextY < 0 || nextY >= GRID_ROWS) {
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
        const nextScore = scoreRef.current + 1;
        scoreRef.current = nextScore;
        setScore(nextScore);
        foodRef.current = spawnFood(snake);
      } else {
        snake.pop();
      }
    };

    const tick = (nowMs: number) => {
      const rawDelta = nowMs - lastFrameMsRef.current;
      lastFrameMsRef.current = nowMs;
      const deltaMs =
        rawDelta > 0 ? Math.min(rawDelta, MAX_FRAME_DELTA_MS) : 0;

      if (phaseRef.current === 'PLAYING') {
        accumulatorMsRef.current += deltaMs;
        const stepMs = Math.max(
          MIN_STEP_MS,
          BASE_STEP_MS - scoreRef.current * STEP_SPEEDUP_MS
        );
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
      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        lastFrameMsRef.current = performance.now();
        accumulatorMsRef.current = 0;
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    rafIdRef.current = window.requestAnimationFrame(tick);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [resetBoard, renderFrame, enterNameEntry]);

  return (
    <div className="tv-surface flex w-full max-w-[760px] flex-col gap-4 rounded-3xl border border-white/15 bg-[#0A0D13]/92 p-5 text-white shadow-2xl backdrop-blur-2xl sm:p-6">
      {/* Header HUD (zero pills) */}
      <div className="flex items-baseline justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h2 className="font-display text-lg font-medium tracking-tight text-white sm:text-xl">
            Snake
          </h2>
          <span className="text-xs text-white/45 sm:text-sm">Solid walls</span>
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
                  Snake
                </p>
                <p className="mt-1 text-xs text-white/60 sm:text-sm">
                  D-pad to steer · Hitting a wall ends the run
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
            ? 'D-pad steer · Back menu'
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
              ? 'border-white/85 bg-white/18 text-white'
              : 'border-transparent text-white/75 hover:bg-white/10 hover:text-white'
          }`}
        >
          Back
        </button>
      </div>
    </div>
  );
});

SnakeArcadeOverlay.displayName = 'SnakeArcadeOverlay';
