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

export type MakeTenDirection = 'up' | 'down' | 'left' | 'right';

export interface MakeTenHandle {
  handleDirection: (dir: MakeTenDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
}

interface MakeTenOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

type GamePhase =
  | 'START'
  | 'PLAYING'
  | 'OVERSHOOT'
  | 'CELEBRATE'
  | 'GAME_OVER'
  | 'NAME_ENTRY';

type NameEntryFocus =
  | { kind: 'quick'; index: number }
  | { kind: 'input' }
  | { kind: 'save' }
  | { kind: 'skip' }
  | { kind: 'exit' };

interface NumberTile {
  id: number;
  value: number;
}

const TILE_COUNT = 6;
const INITIAL_LIVES = 5;
const OVERSHOOT_RESET_MS = 1150;
const CELEBRATE_ADVANCE_MS = 1350;
const NOTICE_CLEAR_MS = 1050;

const NEGATIVE_POOL = [-1, -2, -3];
const SPARK_CLASSES = [
  'animate-maketen-spark-a bg-amber-300',
  'animate-maketen-spark-b bg-emerald-300',
  'animate-maketen-spark-c bg-sky-300',
  'animate-maketen-spark-d bg-amber-200',
  'animate-maketen-spark-e bg-emerald-200',
  'animate-maketen-spark-f bg-yellow-300',
];

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function hasExactSubsetSum(values: number[], target: number): boolean {
  const totalMasks = 1 << values.length;
  for (let mask = 1; mask < totalMasks; mask++) {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < values.length; i++) {
      if (mask & (1 << i)) {
        sum += values[i];
        count += 1;
      }
    }
    if (count >= 2 && sum === target) {
      return true;
    }
  }
  return false;
}

function pickDistinctPositives(
  count: number,
  maxVal: number,
  exclude: Set<number>
): number[] {
  const candidates: number[] = [];
  for (let n = 1; n <= maxVal; n++) {
    if (!exclude.has(n)) candidates.push(n);
  }
  return shuffleArray(candidates).slice(0, count);
}

function pickTargetForRound(round: number): number {
  if (round <= 2) return 5;
  if (round <= 5) return 10;
  if (round <= 8) {
    return 12 + Math.floor(Math.random() * 4); // 12..15
  }
  return 12 + Math.floor(Math.random() * 9); // 12..20
}

function buildPositiveSubset(target: number, maxTile: number): number[] | null {
  // Prefer 2-tile or 3-tile distinct positive solutions
  const twoPairs: [number, number][] = [];
  for (let a = 1; a <= maxTile; a++) {
    const b = target - a;
    if (b > a && b <= maxTile) {
      twoPairs.push([a, b]);
    }
  }
  const triples: [number, number, number][] = [];
  for (let a = 1; a <= maxTile; a++) {
    for (let b = a + 1; b <= maxTile; b++) {
      const c = target - a - b;
      if (c > b && c <= maxTile) {
        triples.push([a, b, c]);
      }
    }
  }

  if (target <= 10 && twoPairs.length > 0 && Math.random() < 0.6) {
    return [...twoPairs[Math.floor(Math.random() * twoPairs.length)]];
  }
  if (triples.length > 0 && Math.random() < 0.65) {
    return [...triples[Math.floor(Math.random() * triples.length)]];
  }
  if (twoPairs.length > 0) {
    return [...twoPairs[Math.floor(Math.random() * twoPairs.length)]];
  }
  if (triples.length > 0) {
    return [...triples[Math.floor(Math.random() * triples.length)]];
  }
  return null;
}

function generateMakeTenRound(round: number): { target: number; tiles: NumberTile[] } {
  const target = pickTargetForRound(round);

  if (target === 5) {
    // Distinct positive tiles, excluding 5 itself so kids always combine 2+ numbers
    const values = shuffleArray([1, 2, 3, 4, 6, 7]);
    return {
      target,
      tiles: values.map((value, id) => ({ id, value })),
    };
  }

  if (target <= 10) {
    const subset = buildPositiveSubset(target, 9) ?? [2, 3, 5];
    const used = new Set<number>(subset);
    const extras = pickDistinctPositives(TILE_COUNT - subset.length, 9, used);
    const values = shuffleArray([...subset, ...extras]);
    return {
      target,
      tiles: values.map((value, id) => ({ id, value })),
    };
  }

  // Later rounds (target 12..20): include 1-2 simple subtraction tiles
  for (let attempt = 0; attempt < 25; attempt++) {
    const useNegInSolution = Math.random() < 0.35;
    let values: number[] = [];

    if (useNegInSolution) {
      const neg = NEGATIVE_POOL[Math.floor(Math.random() * NEGATIVE_POOL.length)];
      const boostedTarget = target - neg; // e.g., target 14, neg -2 => need 16
      const posSubset = buildPositiveSubset(boostedTarget, 9);
      if (posSubset) {
        const used = new Set<number>(posSubset);
        const wantSecondNeg = Math.random() < 0.35;
        const extraNegs = wantSecondNeg
          ? NEGATIVE_POOL.filter((n) => n !== neg).slice(0, 1)
          : [];
        const needPos = TILE_COUNT - posSubset.length - 1 - extraNegs.length;
        if (needPos >= 0) {
          const extras = pickDistinctPositives(needPos, 9, used);
          values = [...posSubset, neg, ...extraNegs, ...extras];
        }
      }
    }

    if (values.length !== TILE_COUNT) {
      const posSubset = buildPositiveSubset(target, 9);
      if (!posSubset) continue;
      const used = new Set<number>(posSubset);
      const negCount = posSubset.length <= 3 && Math.random() < 0.4 ? 2 : 1;
      const negs = shuffleArray(NEGATIVE_POOL).slice(0, Math.min(negCount, TILE_COUNT - posSubset.length));
      const extras = pickDistinctPositives(TILE_COUNT - posSubset.length - negs.length, 9, used);
      values = [...posSubset, ...negs, ...extras];
    }

    if (values.length === TILE_COUNT && hasExactSubsetSum(values, target)) {
      const shuffled = shuffleArray(values);
      return {
        target,
        tiles: shuffled.map((value, id) => ({ id, value })),
      };
    }
  }

  // Guaranteed-solvable fallback for targets 12..20
  const fallbackPos = [6, 7, 8, 9, 4];
  const fallbackVals = shuffleArray([...fallbackPos.slice(0, 4), Math.max(1, target - 13), -2]);
  if (hasExactSubsetSum(fallbackVals, target)) {
    return {
      target,
      tiles: fallbackVals.map((value, id) => ({ id, value })),
    };
  }
  const safeTriple = buildPositiveSubset(target, 9) ?? [4, 5, Math.max(1, target - 9)];
  const used = new Set<number>(safeTriple);
  const safeNeg = -2;
  const safeExtras = pickDistinctPositives(Math.max(0, TILE_COUNT - safeTriple.length - 1), 9, used);
  return {
    target,
    tiles: shuffleArray([...safeTriple, safeNeg, ...safeExtras])
      .slice(0, TILE_COUNT)
      .map((value, id) => ({ id, value })),
  };
}

function formatTileLabel(value: number): string {
  return value < 0 ? `${value}` : `${value}`;
}

export const MakeTenOverlay = forwardRef<MakeTenHandle, MakeTenOverlayProps>(
  ({ onBackToArcade, onScoreSaved }, ref) => {
    const nameInputRef = useRef<HTMLInputElement | null>(null);

    // Mutable game state stored in refs; React state updates only for discrete UI changes
    const phaseRef = useRef<GamePhase>('START');
    const roundRef = useRef<number>(1);
    const targetRef = useRef<number>(5);
    const tilesRef = useRef<NumberTile[]>([]);
    const pickedIdsRef = useRef<Set<number>>(new Set());
    const totalRef = useRef<number>(0);
    const livesRef = useRef<number>(INITIAL_LIVES);
    const streakRef = useRef<number>(0);
    const runBestStreakRef = useRef<number>(0);
    const startFocusRef = useRef<0 | 1>(0); // 0 = Start, 1 = Exit
    const endFocusRef = useRef<0 | 1>(0); // 0 = Play Again, 1 = Exit
    const playFocusRef = useRef<number>(0); // 0..5 = tiles, 6 = Reset, 7 = Exit
    const timerRef = useRef<number | null>(null);
    const noticeTimerRef = useRef<number | null>(null);

    const onBackToArcadeRef = useRef(onBackToArcade);
    onBackToArcadeRef.current = onBackToArcade;
    const onScoreSavedRef = useRef(onScoreSaved);
    onScoreSavedRef.current = onScoreSaved;

    // Minimal HUD & grid display state
    const [phase, setPhase] = useState<GamePhase>('START');
    const [round, setRound] = useState<number>(1);
    const [target, setTarget] = useState<number>(5);
    const [tiles, setTiles] = useState<NumberTile[]>([]);
    const [pickedIds, setPickedIds] = useState<number[]>([]);
    const [total, setTotal] = useState<number>(0);
    const [lives, setLives] = useState<number>(INITIAL_LIVES);
    const [streak, setStreak] = useState<number>(0);
    const [runBestStreak, setRunBestStreak] = useState<number>(0);
    const [record, setRecord] = useState<ArcadeGameRecord>(() =>
      getArcadeGameRecord('math_make10')
    );
    const [recentNames, setRecentNames] = useState<string[]>(() =>
      getArcadeRecentNames()
    );
    const [lastRunScore, setLastRunScore] = useState<number | null>(null);
    const [lastRunNote, setLastRunNote] = useState<string | null>(null);
    const [playerName, setPlayerName] = useState<string>('');
    const [startFocus, setStartFocus] = useState<0 | 1>(0);
    const [endFocus, setEndFocus] = useState<0 | 1>(0);
    const [nameFocus, setNameFocus] = useState<NameEntryFocus>({ kind: 'input' });
    const [playFocus, setPlayFocus] = useState<number>(0);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [shakeKey, setShakeKey] = useState<number>(0);
    const [sparkKey, setSparkKey] = useState<number>(0);

    const recentNamesRef = useRef(recentNames);
    recentNamesRef.current = recentNames;
    const playerNameRef = useRef(playerName);
    playerNameRef.current = playerName;
    const nameFocusRef = useRef(nameFocus);
    nameFocusRef.current = nameFocus;

    const bestStreak = record.highScore;
    const isNewTopPending = runBestStreak > bestStreak;

    const clearPendingTimer = useCallback(() => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }, []);

    const clearNoticeTimer = useCallback(() => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    }, []);

    const showBriefFeedback = useCallback(
      (msg: string, ms: number = NOTICE_CLEAR_MS) => {
        clearNoticeTimer();
        setFeedback(msg);
        noticeTimerRef.current = window.setTimeout(() => {
          noticeTimerRef.current = null;
          setFeedback(null);
        }, ms);
      },
      [clearNoticeTimer]
    );

    const loadRound = useCallback(
      (nextRound: number) => {
        clearPendingTimer();
        clearNoticeTimer();
        const generated = generateMakeTenRound(nextRound);
        roundRef.current = nextRound;
        targetRef.current = generated.target;
        tilesRef.current = generated.tiles;
        pickedIdsRef.current = new Set();
        totalRef.current = 0;
        playFocusRef.current = 0;
        phaseRef.current = 'PLAYING';

        setRound(nextRound);
        setTarget(generated.target);
        setTiles(generated.tiles);
        setPickedIds([]);
        setTotal(0);
        setPlayFocus(0);
        setFeedback(null);
        setPhase('PLAYING');
      },
      [clearPendingTimer, clearNoticeTimer]
    );

    const resetCurrentRound = useCallback(() => {
      clearPendingTimer();
      clearNoticeTimer();
      pickedIdsRef.current = new Set();
      totalRef.current = 0;
      phaseRef.current = 'PLAYING';
      setPickedIds([]);
      setTotal(0);
      setFeedback(null);
      setPhase('PLAYING');
    }, [clearPendingTimer, clearNoticeTimer]);

    const blurNameInputClean = useCallback(() => {
      const el = nameInputRef.current;
      if (!el) return;
      armTextInputBorderOnly(el);
      if (document.activeElement === el) {
        el.blur();
      }
    }, []);

    const startGame = useCallback(() => {
      blurNameInputClean();
      livesRef.current = INITIAL_LIVES;
      setLives(INITIAL_LIVES);
      streakRef.current = 0;
      setStreak(0);
      runBestStreakRef.current = 0;
      setRunBestStreak(0);
      setLastRunNote(null);
      loadRound(1);
    }, [blurNameInputClean, loadRound]);

    const enterNameEntry = useCallback((finalScore: number) => {
      clearPendingTimer();
      clearNoticeTimer();
      const names = getArcadeRecentNames();
      setRecentNames(names);
      recentNamesRef.current = names;
      setPlayerName('');
      playerNameRef.current = '';
      setRunBestStreak(finalScore);
      setLastRunScore(finalScore);
      const initialFocus: NameEntryFocus =
        names.length > 0 ? { kind: 'quick', index: 0 } : { kind: 'input' };
      nameFocusRef.current = initialFocus;
      setNameFocus(initialFocus);
      phaseRef.current = 'NAME_ENTRY';
      setPhase('NAME_ENTRY');
      setFeedback('Out of lives — save your best streak!');
    }, [clearPendingTimer, clearNoticeTimer]);

    const commitScoreWithName = useCallback(
      (rawName: string) => {
        const finalScore = runBestStreakRef.current;
        const cleanName = sanitizePlayerName(rawName) || 'Player';
        blurNameInputClean();
        const result = recordArcadeScore('math_make10', cleanName, finalScore);
        setRecord(result.record);
        setRecentNames(result.recentNames);
        recentNamesRef.current = result.recentNames;
        setLastRunScore(finalScore);
        setLastRunNote(
          result.isNewTopScore
            ? `Saved · New #1 by ${cleanName}`
            : `Saved as ${cleanName}`
        );
        startFocusRef.current = 0;
        setStartFocus(0);
        phaseRef.current = 'START';
        setPhase('START');
        setFeedback(null);
        onScoreSavedRef.current?.(result.record);
      },
      [blurNameInputClean]
    );

    const skipScoreRecording = useCallback(() => {
      const finalScore = runBestStreakRef.current;
      blurNameInputClean();
      setLastRunScore(finalScore);
      setLastRunNote('Skipped · Not added to leaderboard');
      startFocusRef.current = 0;
      setStartFocus(0);
      phaseRef.current = 'START';
      setPhase('START');
      setFeedback(null);
    }, [blurNameInputClean]);

    const exitGame = useCallback(() => {
      clearPendingTimer();
      clearNoticeTimer();
      blurNameInputClean();
      onBackToArcadeRef.current();
    }, [clearPendingTimer, clearNoticeTimer, blurNameInputClean]);

    const pickTile = useCallback(
      (tileIndex: number) => {
        if (phaseRef.current !== 'PLAYING') return;
        const tile = tilesRef.current[tileIndex];
        if (!tile) return;
        if (pickedIdsRef.current.has(tile.id)) return;

        const nextTotal = totalRef.current + tile.value;
        if (nextTotal < 0) {
          setShakeKey((k) => k + 1);
          showBriefFeedback('Pick a + first');
          return;
        }

        const nextPicked = new Set(pickedIdsRef.current);
        nextPicked.add(tile.id);
        pickedIdsRef.current = nextPicked;
        totalRef.current = nextTotal;

        setPickedIds(Array.from(nextPicked));
        setTotal(nextTotal);

        if (nextTotal === targetRef.current) {
          clearNoticeTimer();
          clearPendingTimer();
          const nextStreak = streakRef.current + 1;
          streakRef.current = nextStreak;
          setStreak(nextStreak);

          if (nextStreak > runBestStreakRef.current) {
            runBestStreakRef.current = nextStreak;
            setRunBestStreak(nextStreak);
          }

          phaseRef.current = 'CELEBRATE';
          setPhase('CELEBRATE');
          setFeedback(`Yay! You made ${targetRef.current}!`);
          setSparkKey((k) => k + 1);

          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            loadRound(roundRef.current + 1);
          }, CELEBRATE_ADVANCE_MS);
          return;
        }

        if (nextTotal > targetRef.current) {
          clearNoticeTimer();
          clearPendingTimer();
          streakRef.current = 0;
          setStreak(0);
          const nextLives = Math.max(0, livesRef.current - 1);
          livesRef.current = nextLives;
          setLives(nextLives);
          setShakeKey((k) => k + 1);

          if (nextLives <= 0) {
            if (runBestStreakRef.current > 0) {
              enterNameEntry(runBestStreakRef.current);
              return;
            }
            endFocusRef.current = 0;
            setEndFocus(0);
            phaseRef.current = 'GAME_OVER';
            setPhase('GAME_OVER');
            setFeedback('Out of lives — nice try!');
            return;
          }

          phaseRef.current = 'OVERSHOOT';
          setPhase('OVERSHOOT');
          setFeedback(
            nextLives === 1
              ? 'Too much — 1 life left'
              : `Too much — try again`
          );

          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            resetCurrentRound();
          }, OVERSHOOT_RESET_MS);
        }
      },
      [clearPendingTimer, clearNoticeTimer, loadRound, resetCurrentRound, showBriefFeedback, enterNameEntry]
    );

    const handleDirection = useCallback((dir: MakeTenDirection) => {
      const currentPhase = phaseRef.current;

      if (currentPhase === 'START') {
        setStartFocus((prev) => {
          const next: 0 | 1 =
            dir === 'left' || dir === 'right' || dir === 'up' || dir === 'down'
              ? prev === 0
                ? 1
                : 0
              : prev;
          startFocusRef.current = next;
          return next;
        });
        return;
      }

      if (currentPhase === 'GAME_OVER') {
        setEndFocus((prev) => {
          const next: 0 | 1 =
            dir === 'left' || dir === 'right' || dir === 'up' || dir === 'down'
              ? prev === 0
                ? 1
                : 0
              : prev;
          endFocusRef.current = next;
          return next;
        });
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
          } else if (dir === 'down') {
            setNameFocus({ kind: 'exit' });
          }
          return;
        }

        if (current.kind === 'skip') {
          if (dir === 'up') {
            setNameFocus({ kind: 'input' });
          } else if (dir === 'left') {
            setNameFocus({ kind: 'save' });
          } else if (dir === 'down' || dir === 'right') {
            setNameFocus({ kind: 'exit' });
          }
          return;
        }

        if (current.kind === 'exit') {
          if (dir === 'up' || dir === 'left') {
            setNameFocus({ kind: 'skip' });
          }
        }
        return;
      }

      if (currentPhase !== 'PLAYING') return;

      const idx = playFocusRef.current;
      let next = idx;

      if (idx <= 2) {
        if (dir === 'left' && idx > 0) next = idx - 1;
        else if (dir === 'right' && idx < 2) next = idx + 1;
        else if (dir === 'down') next = idx + 3;
      } else if (idx <= 5) {
        if (dir === 'left' && idx > 3) next = idx - 1;
        else if (dir === 'right' && idx < 5) next = idx + 1;
        else if (dir === 'up') next = idx - 3;
        else if (dir === 'down') next = idx === 5 ? 7 : 6;
      } else if (idx === 6) {
        // Reset button
        if (dir === 'up') next = 3;
        else if (dir === 'right') next = 7;
      } else if (idx === 7) {
        // Exit button
        if (dir === 'up') next = 5;
        else if (dir === 'left') next = 6;
      }

      if (next !== idx) {
        playFocusRef.current = next;
        setPlayFocus(next);
      }
    }, []);

    const handleConfirm = useCallback(() => {
      const currentPhase = phaseRef.current;

      if (currentPhase === 'START') {
        if (startFocusRef.current === 0) {
          startGame();
        } else {
          exitGame();
        }
        return;
      }

      if (currentPhase === 'GAME_OVER') {
        if (endFocusRef.current === 0) {
          startGame();
        } else {
          exitGame();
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
        } else if (current.kind === 'exit') {
          exitGame();
        }
        return;
      }

      if (currentPhase === 'CELEBRATE') {
        loadRound(roundRef.current + 1);
        return;
      }

      if (currentPhase === 'OVERSHOOT') {
        resetCurrentRound();
        return;
      }

      const idx = playFocusRef.current;
      if (idx >= 0 && idx < TILE_COUNT) {
        pickTile(idx);
      } else if (idx === 6) {
        resetCurrentRound();
      } else if (idx === 7) {
        exitGame();
      }
    }, [
      startGame,
      exitGame,
      loadRound,
      resetCurrentRound,
      pickTile,
      commitScoreWithName,
      skipScoreRecording,
    ]);

    // Back/Escape is intentionally suppressed so a child cannot accidentally exit;
    // it only blurs active text input, and exiting uses the navigable Exit button.
    const handleBack = useCallback(() => {
      const el = nameInputRef.current;
      if (el && isActivelyEditingTextElement(el)) {
        armTextInputBorderOnly(el);
        el.blur();
        return;
      }
      // Safe no-op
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

    useEffect(() => {
      try {
        window.AmbientHomeGuard?.setGameModalActive?.(true);
      } catch {
        // Ignore native bridge errors
      }
      return () => {
        clearPendingTimer();
        clearNoticeTimer();
      };
    }, [clearPendingTimer, clearNoticeTimer]);

    // Group counting dots cleanly in clusters of 5 for effortless visual counting
    const dotGroups: number[][] = [];
    const safeTotal = Math.max(0, Math.min(total, target));
    for (let i = 0; i < target; i += 5) {
      const group: number[] = [];
      for (let j = i; j < Math.min(i + 5, target); j++) {
        group.push(j);
      }
      dotGroups.push(group);
    }

    const pickedSet = new Set(pickedIds);
    const tileById = new Map<number, number>();
    for (const t of tiles) {
      tileById.set(t.id, t.value);
    }
    const pickedValues: number[] = [];
    for (const id of pickedIds) {
      const val = tileById.get(id);
      if (val !== undefined) pickedValues.push(val);
    }
    const equationText =
      pickedValues.length > 0
        ? `${pickedValues
            .map((val, idx) =>
              idx === 0
                ? `${val}`
                : val < 0
                ? `- ${Math.abs(val)}`
                : `+ ${val}`
            )
            .join(' ')} = ${total}`
        : '';

    const isOvershoot = phase === 'OVERSHOOT';
    const isCelebrate = phase === 'CELEBRATE';

    return (
      <div className="tv-surface flex max-h-[94vh] w-full max-w-[700px] flex-col gap-2.5 overflow-y-auto rounded-3xl border border-white/15 bg-[#0A0D13]/96 p-4 text-white shadow-2xl sm:gap-3 sm:p-5">
        {/* Compact Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="font-display text-xl font-light tracking-tight text-white sm:text-2xl">
            Make 10
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums sm:text-sm">
            <div
              aria-label={`${lives} of ${INITIAL_LIVES} lives remaining`}
              className="flex items-center gap-1"
            >
              {Array.from({ length: INITIAL_LIVES }, (_, idx) => {
                const active = idx < lives;
                return (
                  <svg
                    key={idx}
                    viewBox="0 0 24 24"
                    className={`h-5 w-5 transition-colors sm:h-6 sm:w-6 ${
                      active ? 'text-rose-400' : 'text-white/20'
                    }`}
                    aria-hidden="true"
                  >
                    <path
                      fill={active ? 'currentColor' : 'none'}
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinejoin="round"
                      d="M12 20.5c-.4 0-.8-.1-1.1-.4C6 15.8 3 13 3 9.2 3 6.3 5.2 4 8 4c1.6 0 3.1.8 4 2.1C12.9 4.8 14.4 4 16 4c2.8 0 5 2.3 5 5.2 0 3.8-3 6.6-7.9 10.9-.3.3-.7.4-1.1.4z"
                    />
                    {!active && (
                      <line
                        x1="5"
                        y1="5"
                        x2="19"
                        y2="19"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    )}
                  </svg>
                );
              })}
            </div>
            <span className="text-white/60">
              Round <span className="font-medium text-white">{round}</span>
            </span>
            <span className="text-white/60">
              Streak <span className="font-medium text-emerald-300">{streak}</span>
            </span>
            <span className="text-white/60">
              Best <span className="font-medium text-amber-300">{bestStreak}</span>
            </span>
          </div>
        </div>

        {phase === 'START' ? (
          <div className="flex flex-col justify-between gap-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:flex-row sm:items-stretch sm:gap-6 sm:p-6">
            <div className="flex flex-1 flex-col justify-center gap-4">
              <div>
                <p className="font-display text-3xl font-semibold tracking-tight text-amber-300 sm:text-4xl">
                  Make 10
                </p>
                <p className="mt-1.5 text-sm text-white/75 sm:text-base">
                  D-pad to move · OK to pick numbers
                </p>
                <p className="mt-1 text-sm text-white/55 tabular-nums">
                  5 lives · Best streak:{' '}
                  <span className="font-medium text-amber-200">{bestStreak}</span>
                  {record.highScoreName && bestStreak > 0 && (
                    <span className="ml-1.5 text-white/45">
                      · {record.highScoreName}
                    </span>
                  )}
                </p>
                {lastRunScore !== null && (
                  <p className="mt-2 text-xs text-white/80 tabular-nums sm:text-sm">
                    Last run: {lastRunScore}
                    {lastRunNote ? ` · ${lastRunNote}` : ''}
                  </p>
                )}
              </div>

              <div className="flex w-full max-w-[320px] items-center gap-3">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={startGame}
                  className={`min-h-[50px] flex-1 rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none sm:text-lg ${
                    startFocus === 0
                      ? 'scale-[1.03] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/70'
                      : 'border-white/20 bg-white/8 text-white/85'
                  }`}
                >
                  Start
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={exitGame}
                  className={`min-h-[50px] flex-1 rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none sm:text-lg ${
                    startFocus === 1
                      ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/70'
                      : 'border-white/20 bg-white/8 text-white/80'
                  }`}
                >
                  Exit
                </button>
              </div>
            </div>

            <div className="flex min-h-0 max-h-[260px] w-full flex-col border-t border-white/12 pt-4 sm:w-[250px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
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
                              ? 'font-semibold text-amber-300'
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
                          idx === 0 ? 'text-amber-200' : 'text-white/70'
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
        ) : phase === 'NAME_ENTRY' ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-amber-300/25 bg-white/[0.04] px-5 py-7">
            <div className="text-center">
              <p className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Out of lives · Best streak{' '}
                <span className="text-amber-300 tabular-nums">{runBestStreak}</span>
              </p>
              <p className="mt-1 text-xs text-white/65 sm:text-sm">
                {isNewTopPending && runBestStreak > 0
                  ? 'New #1 streak! Pick or enter a name to save.'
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
                          ? 'border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/70'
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
                    ? 'border-sky-300 ring-2 ring-sky-300/60'
                    : 'border-white/20'
                }`}
              />
              <button
                type="submit"
                tabIndex={-1}
                onFocus={() => setNameFocus({ kind: 'save' })}
                className={`min-h-[44px] rounded-xl border px-5 text-sm font-medium transition-colors ${
                  nameFocus.kind === 'save'
                    ? 'border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/70'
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
                    ? 'border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/70'
                    : 'border-white/15 bg-transparent text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                Skip
              </button>
            </form>

            <div className="flex w-full justify-end pt-1">
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => setNameFocus({ kind: 'exit' })}
                onClick={exitGame}
                className={`min-h-[44px] min-w-[110px] rounded-xl border px-4 text-sm font-medium transition-colors ${
                  nameFocus.kind === 'exit'
                    ? 'border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/70'
                    : 'border-white/18 bg-white/8 text-white/80 hover:bg-white/12 hover:text-white'
                }`}
              >
                Exit
              </button>
            </div>
          </div>
        ) : phase === 'GAME_OVER' ? (
          <div className="flex flex-col items-center gap-6 rounded-2xl border border-rose-300/25 bg-rose-500/[0.06] px-6 py-10 text-center">
            <div className="flex flex-col items-center gap-2">
              <p className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                Out of lives
              </p>
              <p className="text-sm text-white/75 sm:text-base">
                Round {round} · Best streak{' '}
                <span className="font-medium text-amber-300">{bestStreak}</span>
              </p>
            </div>

            <div className="flex w-full max-w-[360px] items-center justify-center gap-4">
              <button
                type="button"
                tabIndex={-1}
                onClick={startGame}
                className={`min-h-[54px] flex-1 rounded-2xl border px-6 text-lg font-semibold transition-transform focus:outline-none ${
                  endFocus === 0
                    ? 'scale-[1.03] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/70'
                    : 'border-white/20 bg-white/8 text-white/85'
                }`}
              >
                Play Again
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={exitGame}
                className={`min-h-[54px] flex-1 rounded-2xl border px-6 text-lg font-medium transition-transform focus:outline-none ${
                  endFocus === 1
                    ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/70'
                    : 'border-white/20 bg-white/8 text-white/80'
                }`}
              >
                Exit
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 sm:gap-3">
            {/* Target + Equation + Total + Counting Dots */}
            <div
              key={isOvershoot ? `shake-${shakeKey}` : `bar-${round}`}
              className={`relative flex flex-col gap-2 rounded-2xl border px-4 py-2.5 transition-colors sm:py-3 ${
                isCelebrate
                  ? 'border-emerald-300/70 bg-emerald-500/15'
                  : isOvershoot
                  ? 'animate-maketen-shake border-rose-300/70 bg-rose-500/15'
                  : 'border-white/12 bg-white/[0.04]'
              }`}
            >
              {/* Silent visual sparkle burst */}
              {isCelebrate && (
                <div
                  key={`sparks-${sparkKey}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
                >
                  {SPARK_CLASSES.map((cls, i) => (
                    <span
                      key={i}
                      className={`absolute h-3 w-3 rounded-full ${cls}`}
                    />
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 sm:flex-nowrap sm:gap-3">
                <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                  <span className="text-xs font-medium text-white/60 sm:text-sm">
                    Target
                  </span>
                  <span className="font-display text-3xl font-semibold text-amber-300 sm:text-4xl">
                    {target}
                  </span>
                </div>

                {/* Live equation built as tiles are pressed */}
                <div
                  aria-live="polite"
                  className="flex min-h-[34px] min-w-[140px] flex-1 items-center justify-center rounded-xl bg-white/[0.04] px-3 py-0.5 text-center tabular-nums"
                >
                  {equationText ? (
                    <p
                      className={`font-display text-lg font-semibold tracking-wide sm:text-2xl ${
                        isCelebrate
                          ? 'animate-maketen-pop text-emerald-300'
                          : isOvershoot
                          ? 'text-rose-300'
                          : 'text-white'
                      }`}
                    >
                      {equationText}
                    </p>
                  ) : (
                    <p className="text-xs text-white/45 sm:text-sm">
                      Pick tiles to make {target}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                  <span className="text-xs font-medium text-white/60 sm:text-sm">
                    Total
                  </span>
                  <span
                    className={`font-display text-3xl font-semibold sm:text-4xl ${
                      isCelebrate
                        ? 'animate-maketen-pop text-emerald-300'
                        : isOvershoot
                        ? 'text-rose-300'
                        : 'text-white'
                    }`}
                  >
                    {total}
                  </span>
                </div>
              </div>

              {/* Friendly counting dots grouped in 5s */}
              <div
                aria-label={`${safeTotal} of ${target} dots`}
                className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5"
              >
                {dotGroups.map((group, gIdx) => (
                  <div key={gIdx} className="flex items-center gap-1">
                    {group.map((dotIdx) => {
                      const filled = dotIdx < safeTotal;
                      return (
                        <span
                          key={dotIdx}
                          className={`h-3.5 w-3.5 rounded-full border transition-colors sm:h-4 sm:w-4 ${
                            isOvershoot
                              ? 'border-rose-300/80 bg-rose-400/70'
                              : filled
                              ? 'border-emerald-200 bg-emerald-400'
                              : 'border-white/25 bg-white/[0.04]'
                          }`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>

              {/* Gentle status line */}
              {feedback && (
                <p
                  className={`text-center text-sm font-medium sm:text-base ${
                    isCelebrate
                      ? 'animate-maketen-pop text-emerald-200'
                      : isOvershoot
                      ? 'text-rose-200'
                      : 'text-amber-200'
                  }`}
                >
                  {feedback}
                </p>
              )}
            </div>

            {/* Large 2x3 Number Tile Grid */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              {tiles.map((tile, idx) => {
                const isPicked = pickedSet.has(tile.id);
                const isFocused = phase === 'PLAYING' && playFocus === idx;
                const isNegative = tile.value < 0;

                return (
                  <button
                    key={`${round}-${tile.id}`}
                    type="button"
                    tabIndex={-1}
                    aria-disabled={isPicked}
                    onClick={() => {
                      playFocusRef.current = idx;
                      setPlayFocus(idx);
                      pickTile(idx);
                    }}
                    className={`relative flex min-h-[72px] items-center justify-center rounded-2xl border-2 text-3xl font-semibold tabular-nums transition-transform focus:outline-none sm:min-h-[84px] sm:text-4xl ${
                      isPicked
                        ? 'border-white/10 bg-white/[0.03] text-white/25'
                        : isNegative
                        ? 'border-rose-300/45 bg-rose-500/15 text-rose-200'
                        : 'border-white/20 bg-white/[0.08] text-white'
                    } ${
                      isFocused
                        ? 'scale-[1.04] border-sky-300 bg-sky-400/20 text-white ring-2 ring-sky-300/80'
                        : ''
                    }`}
                  >
                    {formatTileLabel(tile.value)}
                    {isPicked && (
                      <span
                        aria-hidden="true"
                        className="absolute right-2.5 top-1.5 text-sm font-semibold text-emerald-300/75"
                      >
                        ✓
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Navigable Reset & Exit buttons (Back button intentionally disabled inside game) */}
            <div className="flex shrink-0 items-center justify-between gap-3">
              <button
                type="button"
                tabIndex={-1}
                onClick={resetCurrentRound}
                className={`min-h-[42px] min-w-[120px] rounded-xl border px-5 text-sm font-medium transition-transform focus:outline-none sm:min-h-[44px] sm:text-base ${
                  phase === 'PLAYING' && playFocus === 6
                    ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/75'
                    : 'border-white/18 bg-white/8 text-white/85'
                }`}
              >
                Reset
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={exitGame}
                className={`min-h-[42px] min-w-[120px] rounded-xl border px-5 text-sm font-medium transition-transform focus:outline-none sm:min-h-[44px] sm:text-base ${
                  phase === 'PLAYING' && playFocus === 7
                    ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/75'
                    : 'border-white/18 bg-white/8 text-white/85'
                }`}
              >
                Exit
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);

MakeTenOverlay.displayName = 'MakeTenOverlay';
