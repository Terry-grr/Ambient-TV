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
  recordArcadeBestScore,
} from '../utils/arcadeScores';
import {
  centerCameraOn,
  generateTreasureLevel,
  loadTreasureHuntSave,
  mazeSizeForLevel,
  saveTreasureHuntState,
  TREASURE_CATALOG,
  TREASURE_VIEW_COLS,
  TREASURE_VIEW_ROWS,
  TreasureHuntSaveState,
  TreasureKind,
  updateCameraForMove,
} from '../utils/treasureMaze';
import { ArcadePauseOverlay, PauseMenuOption } from './ArcadePauseOverlay';
import {
  DoorMarkerIcon,
  PlayerExplorerIcon,
  TreasureSvgIcon,
} from './TreasureHuntIcons';

export type TreasureHuntDirection = 'up' | 'down' | 'left' | 'right';

export interface TreasureHuntHandle {
  handleDirection: (dir: TreasureHuntDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
}

interface TreasureHuntOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

type GamePhase = 'START' | 'PLAYING' | 'PAUSED' | 'LEVEL_COMPLETE';

const PAUSE_OPTIONS: PauseMenuOption[] = [
  { id: 'continue', label: 'Continue' },
  { id: 'restart', label: 'Restart Round' },
  { id: 'save-exit', label: 'Save & Exit' },
  { id: 'exit', label: 'Exit' },
];

function labelForTreasure(kind: TreasureKind): string {
  return TREASURE_CATALOG.find((t) => t.kind === kind)?.label ?? 'Treasure';
}

function totalTreasureCount(inv: Partial<Record<TreasureKind, number>>): number {
  let sum = 0;
  for (const item of TREASURE_CATALOG) {
    sum += inv[item.kind] ?? 0;
  }
  return sum;
}

export const TreasureHuntOverlay = forwardRef<
  TreasureHuntHandle,
  TreasureHuntOverlayProps
>(({ onBackToArcade, onScoreSaved }, ref) => {
  const [savedSnapshot, setSavedSnapshot] = useState<TreasureHuntSaveState | null>(
    () => loadTreasureHuntSave()
  );
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord('treasure_hunt')
  );

  // Mutable game state held in refs; React state updates only on discrete changes
  const phaseRef = useRef<GamePhase>('START');
  const gameRef = useRef<TreasureHuntSaveState | null>(null);
  const startFocusRef = useRef<number>(0);
  const pauseFocusRef = useRef<number>(0);
  const completeFocusRef = useRef<number>(0);
  const noticeTimerRef = useRef<number | null>(null);

  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  const [phase, setPhase] = useState<GamePhase>('START');
  const [game, setGame] = useState<TreasureHuntSaveState | null>(null);
  const [startFocus, setStartFocus] = useState<number>(0);
  const [pauseFocus, setPauseFocus] = useState<number>(0);
  const [completeFocus, setCompleteFocus] = useState<number>(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [bumpKey, setBumpKey] = useState<number>(0);

  const hasSave = savedSnapshot !== null;
  const bestLevel = record.highScore;

  const clearNoticeTimer = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }, []);

  const showBriefNotice = useCallback(
    (msg: string, ms: number = 1400) => {
      clearNoticeTimer();
      setNotice(msg);
      noticeTimerRef.current = window.setTimeout(() => {
        noticeTimerRef.current = null;
        setNotice(null);
      }, ms);
    },
    [clearNoticeTimer]
  );

  const updateBestLevel = useCallback((level: number) => {
    const res = recordArcadeBestScore('treasure_hunt', level, 'Explorer');
    setRecord(res.record);
    onScoreSavedRef.current?.(res.record);
  }, []);

  const startLevelState = useCallback(
    (nextState: TreasureHuntSaveState) => {
      clearNoticeTimer();
      gameRef.current = nextState;
      phaseRef.current = 'PLAYING';
      setGame(nextState);
      setPhase('PLAYING');
      setNotice(null);
      updateBestLevel(nextState.level);
    },
    [clearNoticeTimer, updateBestLevel]
  );

  const startNewGame = useCallback(() => {
    const fresh = generateTreasureLevel(1, undefined, {});
    startLevelState(fresh);
  }, [startLevelState]);

  const continueSavedGame = useCallback(() => {
    const snapshot = loadTreasureHuntSave() ?? savedSnapshot;
    if (!snapshot) {
      startNewGame();
      return;
    }
    startLevelState({
      ...snapshot,
      inventory: { ...snapshot.inventory },
    });
  }, [savedSnapshot, startLevelState, startNewGame]);

  const advanceToNextLevel = useCallback(() => {
    const cur = gameRef.current;
    if (!cur) {
      startNewGame();
      return;
    }
    // Exit side of current maze becomes the entrance side of next level
    const next = generateTreasureLevel(
      cur.level + 1,
      cur.exitSide,
      cur.inventory
    );
    startLevelState(next);
  }, [startLevelState, startNewGame]);

  const restartCurrentRound = useCallback(() => {
    const cur = gameRef.current;
    if (!cur) {
      startNewGame();
      return;
    }
    clearNoticeTimer();
    const nextInventory = { ...cur.inventory };
    if (cur.treasureCollected) {
      const prevCount = nextInventory[cur.treasureKind] ?? 0;
      if (prevCount <= 1) {
        delete nextInventory[cur.treasureKind];
      } else {
        nextInventory[cur.treasureKind] = prevCount - 1;
      }
    }
    const resetState: TreasureHuntSaveState = {
      ...cur,
      playerPos: { x: cur.entrancePos.x, y: cur.entrancePos.y },
      treasureCollected: false,
      inventory: nextInventory,
      camera: centerCameraOn(cur.entrancePos, cur.size),
      updatedAt: Date.now(),
    };
    gameRef.current = resetState;
    phaseRef.current = 'PLAYING';
    setGame(resetState);
    setPhase('PLAYING');
    setNotice(null);
  }, [clearNoticeTimer, startNewGame]);

  const saveAndExit = useCallback(() => {
    clearNoticeTimer();
    const cur = gameRef.current;
    if (cur) {
      const toSave: TreasureHuntSaveState =
        phaseRef.current === 'LEVEL_COMPLETE'
          ? generateTreasureLevel(cur.level + 1, cur.exitSide, cur.inventory)
          : {
              ...cur,
              updatedAt: Date.now(),
            };
      saveTreasureHuntState(toSave);
      setSavedSnapshot(toSave);
      updateBestLevel(cur.level);
    }
    onBackToArcadeRef.current();
  }, [clearNoticeTimer, updateBestLevel]);

  const exitGame = useCallback(() => {
    clearNoticeTimer();
    onBackToArcadeRef.current();
  }, [clearNoticeTimer]);

  const openPause = useCallback(() => {
    if (phaseRef.current !== 'PLAYING') return;
    clearNoticeTimer();
    pauseFocusRef.current = 0;
    setPauseFocus(0);
    phaseRef.current = 'PAUSED';
    setPhase('PAUSED');
  }, [clearNoticeTimer]);

  const closePause = useCallback(() => {
    if (phaseRef.current !== 'PAUSED') return;
    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
  }, []);

  const handlePauseSelect = useCallback(
    (id: PauseMenuOption['id']) => {
      if (id === 'continue') {
        closePause();
      } else if (id === 'restart') {
        restartCurrentRound();
      } else if (id === 'save-exit') {
        saveAndExit();
      } else if (id === 'exit') {
        exitGame();
      }
    },
    [closePause, restartCurrentRound, saveAndExit, exitGame]
  );

  const attemptMove = useCallback(
    (dir: TreasureHuntDirection) => {
      if (phaseRef.current !== 'PLAYING') return;
      const cur = gameRef.current;
      if (!cur) return;

      const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
      const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
      const nx = cur.playerPos.x + dx;
      const ny = cur.playerPos.y + dy;

      if (
        nx < 0 ||
        ny < 0 ||
        nx >= cur.size ||
        ny >= cur.size ||
        cur.grid[ny][nx] !== 1
      ) {
        setBumpKey((k) => k + 1);
        return;
      }

      const nextPlayer = { x: nx, y: ny };
      const nextCamera = updateCameraForMove(
        cur.camera,
        nextPlayer,
        dir,
        cur.size,
        TREASURE_VIEW_COLS,
        TREASURE_VIEW_ROWS
      );

      let nextCollected = cur.treasureCollected;
      let nextInventory = cur.inventory;
      let pickedJustNow = false;

      if (
        !cur.treasureCollected &&
        nx === cur.treasurePos.x &&
        ny === cur.treasurePos.y
      ) {
        nextCollected = true;
        pickedJustNow = true;
        nextInventory = {
          ...cur.inventory,
          [cur.treasureKind]: (cur.inventory[cur.treasureKind] ?? 0) + 1,
        };
      }

      const updated: TreasureHuntSaveState = {
        ...cur,
        playerPos: nextPlayer,
        camera: nextCamera,
        treasureCollected: nextCollected,
        inventory: nextInventory,
        updatedAt: Date.now(),
      };
      gameRef.current = updated;
      setGame(updated);

      if (pickedJustNow) {
        showBriefNotice(`Found the ${labelForTreasure(cur.treasureKind)}! Head to the Exit.`);
        return;
      }

      if (nx === cur.exitPos.x && ny === cur.exitPos.y) {
        if (nextCollected) {
          clearNoticeTimer();
          updateBestLevel(cur.level);
          completeFocusRef.current = 0;
          setCompleteFocus(0);
          phaseRef.current = 'LEVEL_COMPLETE';
          setPhase('LEVEL_COMPLETE');
          setNotice(null);
        } else {
          showBriefNotice(`Find the ${labelForTreasure(cur.treasureKind)} first!`);
        }
      }
    },
    [showBriefNotice, clearNoticeTimer, updateBestLevel]
  );

  const handleDirection = useCallback(
    (dir: TreasureHuntDirection) => {
      const curPhase = phaseRef.current;

      if (curPhase === 'START') {
        const optionCount = hasSave ? 3 : 2;
        setStartFocus((prev) => {
          const next =
            dir === 'up' || dir === 'left'
              ? (prev - 1 + optionCount) % optionCount
              : (prev + 1) % optionCount;
          startFocusRef.current = next;
          return next;
        });
        return;
      }

      if (curPhase === 'PAUSED') {
        setPauseFocus((prev) => {
          const next =
            dir === 'up' || dir === 'left'
              ? (prev - 1 + PAUSE_OPTIONS.length) % PAUSE_OPTIONS.length
              : (prev + 1) % PAUSE_OPTIONS.length;
          pauseFocusRef.current = next;
          return next;
        });
        return;
      }

      if (curPhase === 'LEVEL_COMPLETE') {
        setCompleteFocus((prev) => {
          const next =
            dir === 'up' || dir === 'left'
              ? (prev - 1 + 3) % 3
              : (prev + 1) % 3;
          completeFocusRef.current = next;
          return next;
        });
        return;
      }

      attemptMove(dir);
    },
    [hasSave, attemptMove]
  );

  const handleConfirm = useCallback(() => {
    const curPhase = phaseRef.current;

    if (curPhase === 'START') {
      const idx = startFocusRef.current;
      if (hasSave) {
        if (idx === 0) continueSavedGame();
        else if (idx === 1) startNewGame();
        else exitGame();
      } else {
        if (idx === 0) startNewGame();
        else exitGame();
      }
      return;
    }

    if (curPhase === 'PAUSED') {
      const chosen = PAUSE_OPTIONS[pauseFocusRef.current];
      if (chosen) handlePauseSelect(chosen.id);
      return;
    }

    if (curPhase === 'LEVEL_COMPLETE') {
      const idx = completeFocusRef.current;
      if (idx === 0) advanceToNextLevel();
      else if (idx === 1) saveAndExit();
      else exitGame();
      return;
    }
  }, [
    hasSave,
    continueSavedGame,
    startNewGame,
    exitGame,
    handlePauseSelect,
    advanceToNextLevel,
    saveAndExit,
  ]);

  const handleBack = useCallback(() => {
    const curPhase = phaseRef.current;
    if (curPhase === 'PLAYING') {
      openPause();
      return;
    }
    if (curPhase === 'PAUSED') {
      closePause();
      return;
    }
    if (curPhase === 'START' || curPhase === 'LEVEL_COMPLETE') {
      exitGame();
    }
  }, [openPause, closePause, exitGame]);

  useImperativeHandle(
    ref,
    () => ({
      handleDirection,
      handleConfirm,
      handleBack,
    }),
    [handleDirection, handleConfirm, handleBack]
  );

  useEffect(() => {
    try {
      window.AmbientHomeGuard?.setGameModalActive?.(true);
    } catch {
      // Ignore native bridge errors
    }
    return () => {
      clearNoticeTimer();
    };
  }, [clearNoticeTimer]);

  const startOptions = hasSave
    ? [
        { id: 'continue', label: `Continue (Lvl ${savedSnapshot.level})`, action: continueSavedGame },
        { id: 'new', label: 'New Game', action: startNewGame },
        { id: 'exit', label: 'Exit', action: exitGame },
      ]
    : [
        { id: 'new', label: 'New Game', action: startNewGame },
        { id: 'exit', label: 'Exit', action: exitGame },
      ];

  const invSource = game?.inventory ?? savedSnapshot?.inventory ?? {};
  const collectedTotal = totalTreasureCount(invSource);

  const visibleCols = game ? Math.min(game.size, TREASURE_VIEW_COLS) : 10;
  const visibleRows = game ? Math.min(game.size, TREASURE_VIEW_ROWS) : 10;
  const gridColsClass = visibleCols >= 12 ? 'grid-cols-12' : 'grid-cols-10';
  const canScrollLeft = Boolean(game && game.camera.x > 0);
  const canScrollRight = Boolean(game && game.camera.x + visibleCols < game.size);
  const canScrollUp = Boolean(game && game.camera.y > 0);
  const canScrollDown = Boolean(game && game.camera.y + visibleRows < game.size);

  return (
    <div className="tv-surface relative flex max-h-[94vh] w-full max-w-[820px] flex-col gap-3 overflow-hidden rounded-3xl border border-white/15 bg-[#0A0D13]/96 p-4 text-white shadow-2xl sm:p-5">
      {/* Compact Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-xl font-light tracking-tight text-white sm:text-2xl">
          Treasure Hunt
        </h2>
        <div className="flex items-center gap-4 text-xs tabular-nums sm:text-sm">
          {game && (
            <>
              <span className="text-white/60">
                Level <span className="font-medium text-white">{game.level}</span>
              </span>
              <span className="text-white/60">
                Maze{' '}
                <span className="font-medium text-sky-300">
                  {game.size}×{game.size}
                </span>
              </span>
            </>
          )}
          <span className="text-white/60">
            Best <span className="font-medium text-amber-300">{bestLevel > 0 ? `Lvl ${bestLevel}` : '—'}</span>
          </span>
        </div>
      </div>

      {phase === 'START' ? (
        <div className="flex flex-col justify-between gap-5 rounded-2xl border border-white/10 bg-[#050608] p-6 sm:flex-row sm:items-center sm:gap-8">
          <div className="flex flex-1 flex-col items-start gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/40 bg-amber-400/15">
                <TreasureSvgIcon kind="chest" className="h-9 w-9" />
              </div>
              <div>
                <p className="font-display text-3xl font-semibold tracking-tight text-amber-300">
                  Treasure Hunt
                </p>
                <p className="text-sm text-white/70">
                  D-pad to move · Back to pause
                </p>
              </div>
            </div>

            <div className="flex w-full max-w-[300px] flex-col gap-2.5">
              {startOptions.map((opt, idx) => (
                <button
                  key={opt.id}
                  type="button"
                  tabIndex={-1}
                  onFocus={() => {
                    startFocusRef.current = idx;
                    setStartFocus(idx);
                  }}
                  onClick={opt.action}
                  className={`min-h-[48px] w-full rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none sm:text-lg ${
                    startFocus === idx
                      ? opt.id === 'continue'
                        ? 'scale-[1.03] border-sky-300 bg-emerald-500/30 text-white ring-2 ring-sky-300/85'
                        : 'scale-[1.03] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/85'
                      : 'border-white/20 bg-white/[0.07] text-white/85'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex w-full flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:w-[240px]">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-medium tracking-wide text-white/65 uppercase">
                Saved Bag
              </span>
              <span className="text-xs text-amber-300 tabular-nums">
                {collectedTotal} found
              </span>
            </div>
            {collectedTotal === 0 ? (
              <p className="py-3 text-xs text-white/45 sm:text-sm">
                Find treasure inside each maze to fill your bag.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {TREASURE_CATALOG.filter((item) => (invSource[item.kind] ?? 0) > 0).map(
                  (item) => (
                    <div
                      key={item.kind}
                      className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5"
                    >
                      <TreasureSvgIcon kind={item.kind} className="h-5 w-5 shrink-0" />
                      <span className="text-sm font-medium text-white tabular-nums">
                        ×{invSource[item.kind]}
                      </span>
                    </div>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      ) : phase === 'LEVEL_COMPLETE' && game ? (
        <div className="flex flex-col items-center gap-5 rounded-2xl border-2 border-emerald-300/50 bg-[#050608] px-6 py-8 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/50 bg-amber-400/15">
            <TreasureSvgIcon kind={game.treasureKind} className="h-11 w-11" />
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-display text-3xl font-semibold text-emerald-300 sm:text-4xl">
              Level {game.level} Complete!
            </p>
            <p className="text-sm text-white/75 sm:text-base">
              Added 1 {labelForTreasure(game.treasureKind)} · Next maze:{' '}
              {mazeSizeForLevel(game.level + 1)}×{mazeSizeForLevel(game.level + 1)}
            </p>
          </div>
          <div className="flex w-full max-w-[460px] flex-wrap items-center justify-center gap-3">
            {[
              { id: 'next', label: 'Next Level', action: advanceToNextLevel },
              { id: 'save', label: 'Save & Exit', action: saveAndExit },
              { id: 'exit', label: 'Exit', action: exitGame },
            ].map((opt, idx) => (
              <button
                key={opt.id}
                type="button"
                tabIndex={-1}
                onFocus={() => {
                  completeFocusRef.current = idx;
                  setCompleteFocus(idx);
                }}
                onClick={opt.action}
                className={`min-h-[50px] flex-1 min-w-[130px] rounded-2xl border px-4 text-base font-semibold transition-transform focus:outline-none ${
                  completeFocus === idx
                    ? opt.id === 'next'
                      ? 'scale-[1.03] border-sky-300 bg-emerald-500/30 text-white ring-2 ring-sky-300/85'
                      : 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/85'
                    : 'border-white/20 bg-white/[0.07] text-white/85'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        game && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
            {/* Fixed-size Scrolling Maze Viewport */}
            <div className="relative flex flex-1 flex-col items-center justify-center rounded-2xl border border-white/12 bg-[#050608] p-3">
              {canScrollUp && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 text-xs text-sky-300/80"
                >
                  ▲
                </span>
              )}
              {canScrollDown && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 text-xs text-sky-300/80"
                >
                  ▼
                </span>
              )}
              {canScrollLeft && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-xs text-sky-300/80"
                >
                  ◄
                </span>
              )}
              {canScrollRight && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-sky-300/80"
                >
                  ►
                </span>
              )}

              <div
                key={`maze-bump-${bumpKey}`}
                role="grid"
                aria-label={`Treasure Hunt maze level ${game.level}`}
                className={`grid ${gridColsClass} gap-[2px] rounded-xl bg-[#050608] p-1`}
              >
                {Array.from({ length: visibleRows }, (_, ry) => {
                  const wy = game.camera.y + ry;
                  return Array.from({ length: visibleCols }, (_, rx) => {
                    const wx = game.camera.x + rx;
                    const isWall = game.grid[wy]?.[wx] !== 1;
                    const isPlayer =
                      game.playerPos.x === wx && game.playerPos.y === wy;
                    const isTreasure =
                      !game.treasureCollected &&
                      game.treasurePos.x === wx &&
                      game.treasurePos.y === wy;
                    const isEntrance =
                      game.entrancePos.x === wx && game.entrancePos.y === wy;
                    const isExit =
                      game.exitPos.x === wx && game.exitPos.y === wy;

                    return (
                      <div
                        key={`${rx}-${ry}`}
                        className={`flex h-9 w-9 items-center justify-center rounded-md sm:h-10 sm:w-10 ${
                          isWall
                            ? 'border border-sky-400/25 bg-sky-950/80'
                            : isExit && game.treasureCollected
                            ? 'border border-emerald-300/60 bg-emerald-500/20'
                            : isTreasure
                            ? 'border border-amber-300/50 bg-amber-400/15'
                            : 'bg-[#0E131D]'
                        }`}
                      >
                        {isPlayer ? (
                          <PlayerExplorerIcon className="h-7 w-7 sm:h-8 sm:w-8" />
                        ) : isTreasure ? (
                          <TreasureSvgIcon
                            kind={game.treasureKind}
                            className="h-6 w-6 sm:h-7 sm:w-7"
                          />
                        ) : isExit ? (
                          <DoorMarkerIcon
                            kind={
                              game.treasureCollected ? 'exit-open' : 'exit-locked'
                            }
                            className="h-6 w-6 sm:h-7 sm:w-7"
                          />
                        ) : isEntrance ? (
                          <DoorMarkerIcon
                            kind="entrance"
                            className="h-6 w-6 opacity-75 sm:h-7 sm:w-7"
                          />
                        ) : null}
                      </div>
                    );
                  });
                })}
              </div>
            </div>

            {/* Compact Inventory & Objective Sidebar */}
            <div className="flex w-full shrink-0 flex-col justify-between gap-3 rounded-2xl border border-white/12 bg-white/[0.03] p-4 sm:w-[205px]">
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-white/10 bg-[#050608]/80 p-3 text-center">
                  <p className="text-[11px] font-medium tracking-wider text-white/50 uppercase">
                    Goal
                  </p>
                  <div className="mt-1.5 flex items-center justify-center gap-2">
                    {game.treasureCollected ? (
                      <>
                        <DoorMarkerIcon kind="exit-open" className="h-6 w-6" />
                        <span className="text-sm font-semibold text-emerald-300">
                          Reach Exit
                        </span>
                      </>
                    ) : (
                      <>
                        <TreasureSvgIcon kind={game.treasureKind} className="h-6 w-6" />
                        <span className="text-sm font-semibold text-amber-200">
                          Find {labelForTreasure(game.treasureKind)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="text-xs font-medium tracking-wide text-white/65 uppercase">
                      Inventory
                    </span>
                    <span className="text-xs text-amber-300 tabular-nums">
                      {collectedTotal}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TREASURE_CATALOG.map((item) => {
                      const count = game.inventory[item.kind] ?? 0;
                      return (
                        <div
                          key={item.kind}
                          className={`flex items-center gap-1.5 rounded-xl border px-2 py-1.5 ${
                            count > 0
                              ? 'border-amber-300/35 bg-amber-400/10 text-white'
                              : 'border-white/8 bg-white/[0.02] text-white/30'
                          }`}
                        >
                          <TreasureSvgIcon kind={item.kind} className="h-5 w-5 shrink-0" />
                          <span className="text-xs font-semibold tabular-nums">
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {notice && (
                  <p className="rounded-xl border border-amber-300/35 bg-amber-400/10 px-2.5 py-2 text-center text-xs font-medium text-amber-100">
                    {notice}
                  </p>
                )}
              </div>

              <p className="text-center text-xs text-white/45">
                Back · Pause menu
              </p>
            </div>
          </div>
        )
      )}

      {phase === 'PAUSED' && (
        <ArcadePauseOverlay
          title="Treasure Hunt"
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

TreasureHuntOverlay.displayName = 'TreasureHuntOverlay';
