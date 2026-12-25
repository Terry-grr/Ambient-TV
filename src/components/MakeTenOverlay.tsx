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

const PAUSE_OPTIONS: readonly PauseMenuOption[] = [
  { id: 'continue', label: 'Continue' },
  { id: 'restart', label: 'Restart Round' },
  { id: 'exit', label: 'Exit' },
];

export type MakeTenDirection = 'up' | 'down' | 'left' | 'right';

export interface MakeTenHandle {
  handleDirection: (dir: MakeTenDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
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
  | 'MILESTONE'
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

const NEGATIVE_POOL_EARLY = [-1, -2, -3];
const NEGATIVE_POOL_ADVANCED = [-1, -2, -3, -4, -5];
const SPARK_CLASSES = [
  'animate-maketen-spark-a bg-amber-300',
  'animate-maketen-spark-b bg-emerald-300',
  'animate-maketen-spark-c bg-sky-300',
  'animate-maketen-spark-d bg-amber-200',
  'animate-maketen-spark-e bg-emerald-200',
  'animate-maketen-spark-f bg-yellow-300',
];

const TWO_TILE_TARGET_LIMIT = 30;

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

function has2TileSolution(values: number[], target: number): boolean {
  const n = values.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (values[i] + values[j] === target) return true;
    }
  }
  return false;
}

function has2Or3TileSolution(values: number[], target: number): boolean {
  const n = values.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (values[i] + values[j] === target) return true;
      for (let k = j + 1; k < n; k++) {
        if (values[i] + values[j] + values[k] === target) return true;
      }
    }
  }
  return false;
}

function pickPositivesWithRepeats(
  count: number,
  maxVal: number,
  counts: Map<number, number>,
  maxCopies: number = 2
): number[] {
  if (count <= 0) return [];
  const chosen: number[] = [];
  for (let i = 0; i < count; i++) {
    const candidates: number[] = [];
    for (let n = 1; n <= maxVal; n++) {
      if ((counts.get(n) ?? 0) < maxCopies) candidates.push(n);
    }
    if (candidates.length === 0) {
      candidates.push(1 + Math.floor(Math.random() * Math.max(1, maxVal)));
    }
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    chosen.push(pick);
    counts.set(pick, (counts.get(pick) ?? 0) + 1);
  }
  return shuffleArray(chosen);
}

function buildPositivePair(target: number, maxTile: number): [number, number] | null {
  const twoPairs: [number, number][] = [];
  for (let a = 1; a <= maxTile; a++) {
    const b = target - a;
    if (b >= a && b <= maxTile) {
      twoPairs.push([a, b]);
    }
  }
  if (twoPairs.length === 0) return null;
  return twoPairs[Math.floor(Math.random() * twoPairs.length)];
}

function buildPositiveSubset2Or3(target: number, maxTile: number): number[] | null {
  const twoPairs: [number, number][] = [];
  for (let a = 1; a <= maxTile; a++) {
    const b = target - a;
    if (b >= a && b <= maxTile) {
      twoPairs.push([a, b]);
    }
  }
  const triples: [number, number, number][] = [];
  for (let a = 1; a <= maxTile; a++) {
    for (let b = a; b <= maxTile; b++) {
      const c = target - a - b;
      if (c >= b && c <= maxTile) {
        triples.push([a, b, c]);
      }
    }
  }

  if (target <= 10 && twoPairs.length > 0 && Math.random() < 0.6) {
    return [...twoPairs[Math.floor(Math.random() * twoPairs.length)]];
  }
  if (triples.length > 0 && Math.random() < 0.6) {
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

function hasAcceptableMultiplicity(values: number[], maxCopies: number = 3): boolean {
  const counts = new Map<number, number>();
  for (const v of values) {
    const next = (counts.get(v) ?? 0) + 1;
    if (next > maxCopies) return false;
    counts.set(v, next);
  }
  return true;
}

function generateEquationBoard(level: number): { target: number; tiles: NumberTile[] } {
  const target = Math.max(1, level);

  // Level 1: positive only, must always include 1 (duplicates allowed across distinct tiles)
  if (target === 1) {
    const counts = new Map<number, number>([[1, 1]]);
    const extras = pickPositivesWithRepeats(TILE_COUNT - 1, 7, counts, 2);
    const values = shuffleArray([1, ...extras]);
    return {
      target,
      tiles: values.map((value, id) => ({ id, value })),
    };
  }

  // Level 2: positive only, always include [1, 1] so 1 + 1 = 2 is solvable on every board
  if (target === 2) {
    const counts = new Map<number, number>([[1, 2]]);
    const extras = pickPositivesWithRepeats(TILE_COUNT - 2, 7, counts, 2);
    const values = shuffleArray([1, 1, ...extras]);
    return {
      target,
      tiles: values.map((value, id) => ({ id, value })),
    };
  }

  // Level 3+: subtraction (-#) tiles start appearing; duplicates allowed.
  // Levels under 30 ALWAYS guarantee a 2-tile solution.
  const requireTwoTiles = target < TWO_TILE_TARGET_LIMIT;
  const negPool = target <= 10 ? NEGATIVE_POOL_EARLY : NEGATIVE_POOL_ADVANCED;
  const maxPos =
    target <= 8
      ? Math.max(6, target + 3)
      : Math.max(9, Math.ceil(target * 0.65) + 4);

  for (let attempt = 0; attempt < 40; attempt++) {
    const roll = Math.random();
    let values: number[] = [];

    if (roll < (requireTwoTiles ? 0.5 : 0.42)) {
      // Strategy A: 2-tile solution using a negative tile (p + n = target)
      const neg = negPool[Math.floor(Math.random() * negPool.length)];
      const p = target - neg;
      const allowStrategyA = requireTwoTiles ? p >= 1 : p >= 1 && p <= maxPos;
      if (allowStrategyA) {
        const distractorMax = requireTwoTiles ? Math.max(maxPos, p) : maxPos;
        const counts = new Map<number, number>([[p, 1]]);
        const wantSecondNeg = Math.random() < 0.4;
        const extraNegs = wantSecondNeg
          ? shuffleArray(negPool.filter((v) => v !== neg)).slice(0, 1)
          : [];
        const needPos = TILE_COUNT - 2 - extraNegs.length;
        const extras = pickPositivesWithRepeats(needPos, distractorMax, counts, 2);
        values = [p, neg, ...extraNegs, ...extras];
      }
    } else if (!requireTwoTiles && roll < 0.7) {
      // Strategy B (30+ only): 3-tile solution using a negative tile (a + b + n = target)
      const neg = negPool[Math.floor(Math.random() * negPool.length)];
      const boosted = target - neg;
      const twoPairs: [number, number][] = [];
      for (let a = 1; a <= maxPos; a++) {
        const b = boosted - a;
        if (b >= a && b <= maxPos) twoPairs.push([a, b]);
      }
      if (twoPairs.length > 0) {
        const pair = twoPairs[Math.floor(Math.random() * twoPairs.length)];
        const counts = new Map<number, number>();
        for (const v of pair) counts.set(v, (counts.get(v) ?? 0) + 1);
        const wantSecondNeg = Math.random() < 0.35;
        const extraNegs = wantSecondNeg
          ? shuffleArray(negPool.filter((v) => v !== neg)).slice(0, 1)
          : [];
        const needPos = TILE_COUNT - 3 - extraNegs.length;
        const extras = pickPositivesWithRepeats(needPos, maxPos, counts, 2);
        values = [...pair, neg, ...extraNegs, ...extras];
      }
    }

    if (values.length !== TILE_COUNT) {
      // Strategy C: positive solution (strictly 2 tiles under 30; 2 or 3 tiles for 30+) + 1-2 negative tiles
      const posSubset = requireTwoTiles
        ? buildPositivePair(target, Math.max(maxPos, target - 1))
        : buildPositiveSubset2Or3(target, maxPos);
      if (!posSubset) continue;
      const counts = new Map<number, number>();
      for (const v of posSubset) counts.set(v, (counts.get(v) ?? 0) + 1);
      const maxNegs = Math.min(2, TILE_COUNT - posSubset.length);
      const negCount = maxNegs >= 2 && Math.random() < 0.4 ? 2 : 1;
      const negs = shuffleArray(negPool).slice(0, negCount);
      const distractorMax = requireTwoTiles
        ? Math.max(maxPos, ...posSubset)
        : maxPos;
      const extras = pickPositivesWithRepeats(
        TILE_COUNT - posSubset.length - negs.length,
        distractorMax,
        counts,
        2
      );
      values = [...posSubset, ...negs, ...extras];
    }

    const isSolvable = requireTwoTiles
      ? has2TileSolution(values, target)
      : has2Or3TileSolution(values, target);

    if (
      values.length === TILE_COUNT &&
      hasAcceptableMultiplicity(values, 3) &&
      values.some((v) => v < 0) &&
      isSolvable
    ) {
      return {
        target,
        tiles: shuffleArray(values).map((value, id) => ({ id, value })),
      };
    }
  }

  // Deterministic guaranteed-solvable fallback for every level >= 3:
  // (target + 1) + (-1) = target (2 tiles), plus positive tiles (and -2)
  const neededPos = target + 1;
  const fallbackMax = Math.max(maxPos, neededPos + 2, 7);
  const counts = new Map<number, number>([[neededPos, 1]]);
  const extras = pickPositivesWithRepeats(TILE_COUNT - 3, fallbackMax, counts, 2);
  const fallbackVals = shuffleArray([neededPos, -1, -2, ...extras]);
  return {
    target,
    tiles: fallbackVals.map((value, id) => ({ id, value })),
  };
}

function formatTileLabel(value: number, hidePlus: boolean): string {
  if (value > 0) return hidePlus ? `${value}` : `+${value}`;
  return `${value}`;
}

export const MakeTenOverlay = forwardRef<MakeTenHandle, MakeTenOverlayProps>(
  ({ onBackToArcade, onScoreSaved }, ref) => {
    const nameInputRef = useRef<HTMLInputElement | null>(null);

    // Mutable game state stored in refs; React state updates only for discrete UI changes
    const phaseRef = useRef<GamePhase>('START');
    const roundRef = useRef<number>(1);
    const targetRef = useRef<number>(1);
    const tilesRef = useRef<NumberTile[]>([]);
    const pickedIdsRef = useRef<Set<number>>(new Set());
    const totalRef = useRef<number>(0);
    const livesRef = useRef<number>(INITIAL_LIVES);
    const streakRef = useRef<number>(0);
    const runBestStreakRef = useRef<number>(0);
    const startFocusRef = useRef<0 | 1>(0); // 0 = Start, 1 = Exit
    const endFocusRef = useRef<0 | 1>(0); // 0 = Play Again, 1 = Exit
    const milestoneFocusRef = useRef<0 | 1>(0); // 0 = Keep Going, 1 = Exit
    const playFocusRef = useRef<number>(0); // 0..5 = tiles, 6 = Reset, 7 = Enter, 8 = Exit
    const timerRef = useRef<number | null>(null);
    const noticeTimerRef = useRef<number | null>(null);
    const isPausedRef = useRef<boolean>(false);
    const pauseFocusRef = useRef<number>(0);
    const pausedFromPhaseRef = useRef<GamePhase>('PLAYING');

    const onBackToArcadeRef = useRef(onBackToArcade);
    onBackToArcadeRef.current = onBackToArcade;
    const onScoreSavedRef = useRef(onScoreSaved);
    onScoreSavedRef.current = onScoreSaved;

    // Minimal HUD & grid display state
    const [phase, setPhase] = useState<GamePhase>('START');
    const [round, setRound] = useState<number>(1);
    const [boardVersion, setBoardVersion] = useState<number>(0);
    const [target, setTarget] = useState<number>(1);
    const [tiles, setTiles] = useState<NumberTile[]>([]);
    const [pickedIds, setPickedIds] = useState<number[]>([]);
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
    const [milestoneFocus, setMilestoneFocus] = useState<0 | 1>(0);
    const [nameFocus, setNameFocus] = useState<NameEntryFocus>({ kind: 'input' });
    const [playFocus, setPlayFocus] = useState<number>(0);
    const [feedback, setFeedback] = useState<string | null>(null);
    const [shakeKey, setShakeKey] = useState<number>(0);
    const [sparkKey, setSparkKey] = useState<number>(0);
    const [isPaused, setIsPaused] = useState<boolean>(false);
    const [pauseFocus, setPauseFocus] = useState<number>(0);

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
      (nextLevel: number) => {
        clearPendingTimer();
        clearNoticeTimer();
        const generated = generateEquationBoard(nextLevel);
        roundRef.current = nextLevel;
        targetRef.current = generated.target;
        tilesRef.current = generated.tiles;
        pickedIdsRef.current = new Set();
        totalRef.current = 0;
        playFocusRef.current = 0;
        phaseRef.current = 'PLAYING';

        setRound(nextLevel);
        setBoardVersion((v) => v + 1);
        setTarget(generated.target);
        setTiles(generated.tiles);
        setPickedIds([]);
        setPlayFocus(0);
        setFeedback(null);
        setPhase('PLAYING');
      },
      [clearPendingTimer, clearNoticeTimer]
    );

    const advanceAfterCelebrate = useCallback(() => {
      clearPendingTimer();
      clearNoticeTimer();
      const currentLevel = roundRef.current;
      if (currentLevel % 10 === 0) {
        milestoneFocusRef.current = 0;
        setMilestoneFocus(0);
        phaseRef.current = 'MILESTONE';
        setPhase('MILESTONE');
        setFeedback(null);
        setSparkKey((k) => k + 1);
        return;
      }
      loadRound(currentLevel + 1);
    }, [clearPendingTimer, clearNoticeTimer, loadRound]);

    const resetCurrentRound = useCallback(() => {
      clearPendingTimer();
      clearNoticeTimer();
      pickedIdsRef.current = new Set();
      totalRef.current = 0;
      phaseRef.current = 'PLAYING';
      setPickedIds([]);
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
      isPausedRef.current = false;
      setIsPaused(false);
      clearPendingTimer();
      clearNoticeTimer();
      blurNameInputClean();
      onBackToArcadeRef.current();
    }, [clearPendingTimer, clearNoticeTimer, blurNameInputClean]);

    const openPause = useCallback(() => {
      const curPhase = phaseRef.current;
      if (curPhase !== 'PLAYING' && curPhase !== 'OVERSHOOT' && curPhase !== 'CELEBRATE') {
        return;
      }
      pausedFromPhaseRef.current = curPhase;
      clearPendingTimer();
      clearNoticeTimer();
      pauseFocusRef.current = 0;
      setPauseFocus(0);
      isPausedRef.current = true;
      setIsPaused(true);
    }, [clearPendingTimer, clearNoticeTimer]);

    useEffect(() => {
      const suspendForBackground = () => {
        clearPendingTimer();
        clearNoticeTimer();
        openPause();
      };
      const onVisibilityChange = () => {
        if (document.visibilityState !== 'visible') {
          suspendForBackground();
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('pagehide', suspendForBackground);
      window.addEventListener('tv-app-background', suspendForBackground);
      return () => {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('pagehide', suspendForBackground);
        window.removeEventListener('tv-app-background', suspendForBackground);
        clearPendingTimer();
        clearNoticeTimer();
        nameInputRef.current = null;
        tilesRef.current = [];
        pickedIdsRef.current.clear();
      };
    }, [clearPendingTimer, clearNoticeTimer, openPause]);

    const closePause = useCallback(() => {
      if (!isPausedRef.current) return;
      isPausedRef.current = false;
      setIsPaused(false);
      const fromPhase = pausedFromPhaseRef.current;
      pausedFromPhaseRef.current = 'PLAYING';
      if (fromPhase === 'CELEBRATE') {
        advanceAfterCelebrate();
      } else if (fromPhase === 'OVERSHOOT') {
        resetCurrentRound();
      }
    }, [advanceAfterCelebrate, resetCurrentRound]);

    const handlePauseSelect = useCallback(
      (id: PauseMenuOption['id']) => {
        if (id === 'continue') {
          closePause();
        } else if (id === 'restart') {
          isPausedRef.current = false;
          setIsPaused(false);
          pausedFromPhaseRef.current = 'PLAYING';
          loadRound(roundRef.current);
        } else if (id === 'exit') {
          exitGame();
        }
      },
      [closePause, loadRound, exitGame]
    );

    const pickTile = useCallback((tileIndex: number) => {
      if (phaseRef.current !== 'PLAYING') return;
      const tile = tilesRef.current[tileIndex];
      if (!tile) return;
      if (pickedIdsRef.current.has(tile.id)) return;

      // Always start the equation with a positive number
      if (pickedIdsRef.current.size === 0 && tile.value <= 0) {
        showBriefFeedback('Pick a positive number first');
        return;
      }

      clearNoticeTimer();
      const nextTotal = totalRef.current + tile.value;
      const nextPicked = new Set(pickedIdsRef.current);
      nextPicked.add(tile.id);
      pickedIdsRef.current = nextPicked;
      totalRef.current = nextTotal;

      setPickedIds(Array.from(nextPicked));
      setFeedback(null);
    }, [clearNoticeTimer, showBriefFeedback]);

    const submitEquation = useCallback(() => {
      if (phaseRef.current !== 'PLAYING') return;

      if (pickedIdsRef.current.size === 0) {
        showBriefFeedback('Pick some numbers first');
        return;
      }

      const currentTotal = totalRef.current;
      const currentTarget = targetRef.current;

      if (currentTotal === currentTarget) {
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
        setFeedback(`Level ${roundRef.current} complete!`);
        setSparkKey((k) => k + 1);

        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          advanceAfterCelebrate();
        }, CELEBRATE_ADVANCE_MS);
        return;
      }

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

      const relation = currentTotal > currentTarget ? 'too big' : 'too small';
      phaseRef.current = 'OVERSHOOT';
      setPhase('OVERSHOOT');
      setFeedback(
        nextLives === 1
          ? `${currentTotal} is ${relation} — 1 life left`
          : `${currentTotal} is ${relation} — try again`
      );

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        resetCurrentRound();
      }, OVERSHOOT_RESET_MS);
    }, [
      clearPendingTimer,
      clearNoticeTimer,
      advanceAfterCelebrate,
      resetCurrentRound,
      showBriefFeedback,
      enterNameEntry,
    ]);

    const handleDirection = useCallback((dir: MakeTenDirection) => {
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

      if (currentPhase === 'MILESTONE') {
        setMilestoneFocus((prev) => {
          const next: 0 | 1 =
            dir === 'left' || dir === 'right' || dir === 'up' || dir === 'down'
              ? prev === 0
                ? 1
                : 0
              : prev;
          milestoneFocusRef.current = next;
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
        else if (dir === 'down') next = idx + 3; // 3->6 (Reset), 4->7 (=), 5->8 (Exit)
      } else if (idx === 6) {
        // Reset button
        if (dir === 'up') next = 3;
        else if (dir === 'right') next = 7;
      } else if (idx === 7) {
        // Equals button
        if (dir === 'up') next = 4;
        else if (dir === 'left') next = 6;
        else if (dir === 'right') next = 8;
      } else if (idx === 8) {
        // Exit button
        if (dir === 'up') next = 5;
        else if (dir === 'left') next = 7;
      }

      if (next !== idx) {
        playFocusRef.current = next;
        setPlayFocus(next);
      }
    }, []);

    const handleConfirm = useCallback(() => {
      if (isPausedRef.current) {
        const option = PAUSE_OPTIONS[pauseFocusRef.current];
        if (option) handlePauseSelect(option.id);
        return;
      }

      const currentPhase = phaseRef.current;

      if (currentPhase === 'START') {
        if (startFocusRef.current === 0) {
          startGame();
        } else {
          exitGame();
        }
        return;
      }

      if (currentPhase === 'MILESTONE') {
        if (milestoneFocusRef.current === 0) {
          loadRound(roundRef.current + 1);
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
        advanceAfterCelebrate();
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
        submitEquation();
      } else if (idx === 8) {
        exitGame();
      }
    }, [
      startGame,
      exitGame,
      loadRound,
      advanceAfterCelebrate,
      resetCurrentRound,
      pickTile,
      submitEquation,
      commitScoreWithName,
      skipScoreRecording,
      handlePauseSelect,
    ]);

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
      const curPhase = phaseRef.current;
      if (curPhase === 'PLAYING' || curPhase === 'OVERSHOOT' || curPhase === 'CELEBRATE') {
        openPause();
      }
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
      const curPhase = phaseRef.current;
      if (
        curPhase === 'PLAYING' ||
        curPhase === 'OVERSHOOT' ||
        curPhase === 'CELEBRATE'
      ) {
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

    const tileById = new Map<number, number>();
    for (const t of tiles) {
      tileById.set(t.id, t.value);
    }
    const pickedValues: number[] = [];
    for (const id of pickedIds) {
      const val = tileById.get(id);
      if (val !== undefined) pickedValues.push(val);
    }
    const expressionText =
      pickedValues.length > 0
        ? pickedValues
            .map((val, idx) =>
              idx === 0
                ? `${val}`
                : val < 0
                ? `- ${Math.abs(val)}`
                : `+ ${val}`
            )
            .join(' ')
        : '';

    const isOvershoot = phase === 'OVERSHOOT';
    const isCelebrate = phase === 'CELEBRATE';
    const compactDots = target > 10 || pickedValues.length >= 3;
    const dotSizeClass = compactDots
      ? 'h-2.5 w-2.5 sm:h-3 sm:w-3'
      : 'h-3.5 w-3.5 sm:h-4 sm:w-4';

    const renderDotTerm = (count: number, dotClass: string, maxLiteral: number) => {
      if (count > maxLiteral) {
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] px-2 py-0.5 text-xs font-semibold tabular-nums text-white/90 sm:text-sm">
            <span className={`inline-block rounded-full border ${dotSizeClass} ${dotClass}`} />
            × {count}
          </span>
        );
      }
      const chunks: number[][] = [];
      for (let i = 0; i < count; i += 5) {
        const chunk: number[] = [];
        for (let j = i; j < Math.min(i + 5, count); j++) chunk.push(j);
        chunks.push(chunk);
      }
      return (
        <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">
          {chunks.map((chunk, cIdx) => (
            <span key={cIdx} className="inline-flex items-center gap-1">
              {chunk.map((dIdx) => (
                <span
                  key={dIdx}
                  className={`inline-block rounded-full border transition-colors ${dotSizeClass} ${dotClass}`}
                />
              ))}
            </span>
          ))}
        </span>
      );
    };

    return (
      <div className="tv-surface relative flex max-h-[94vh] w-full max-w-[760px] flex-col gap-2.5 overflow-y-auto rounded-3xl border border-white/15 bg-[#0A0D13]/96 p-4 text-white shadow-2xl sm:gap-3 sm:p-5">
        {/* Compact Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 className="font-display text-xl font-light tracking-tight text-white sm:text-2xl">
            Make 10
          </h2>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs tabular-nums sm:text-sm">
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
              Level <span className="font-medium text-white">{round}</span>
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
                  Level = target · 5 lives · Best streak:{' '}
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
        ) : phase === 'MILESTONE' ? (
          <div className="relative flex flex-col items-center gap-5 overflow-hidden rounded-2xl border-2 border-amber-300/60 bg-gradient-to-b from-amber-500/20 via-emerald-500/15 to-sky-500/10 px-6 py-8 text-center">
            {/* Multi-burst silent CSS sparkle celebration */}
            <div
              key={`milestone-sparks-${sparkKey}`}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              <div className="absolute inset-0 flex -translate-x-28 -translate-y-6 scale-125 items-center justify-center">
                {SPARK_CLASSES.map((cls, i) => (
                  <span
                    key={`l-${i}`}
                    className={`absolute h-3.5 w-3.5 rounded-full ${cls}`}
                  />
                ))}
              </div>
              <div className="absolute inset-0 flex -translate-y-8 scale-150 items-center justify-center">
                {SPARK_CLASSES.map((cls, i) => (
                  <span
                    key={`c-${i}`}
                    className={`absolute h-4 w-4 rounded-full ${cls}`}
                  />
                ))}
              </div>
              <div className="absolute inset-0 flex translate-x-28 -translate-y-6 scale-125 rotate-180 items-center justify-center">
                {SPARK_CLASSES.map((cls, i) => (
                  <span
                    key={`r-${i}`}
                    className={`absolute h-3.5 w-3.5 rounded-full ${cls}`}
                  />
                ))}
              </div>
            </div>

            <div className="relative z-10 flex flex-col items-center gap-2">
              <p className="animate-maketen-pop font-display text-3xl font-semibold tracking-tight text-amber-200 sm:text-4xl">
                Congratulations! 🎉
              </p>
              <p className="font-display text-xl font-medium text-emerald-200 sm:text-2xl">
                Level {round} Complete!
              </p>
              <p className="mt-1 text-sm text-white/80 tabular-nums sm:text-base">
                Streak <span className="font-medium text-emerald-300">{streak}</span>
                {' · '}Best{' '}
                <span className="font-medium text-amber-300">{bestStreak}</span>
                {' · '}
                {lives} {lives === 1 ? 'life' : 'lives'} left
              </p>
              <p className="text-xs text-white/60 sm:text-sm">
                Next up: Level {round + 1} (make {round + 1})
              </p>
            </div>

            <div className="relative z-10 flex w-full max-w-[380px] items-center justify-center gap-4 pt-1">
              <button
                type="button"
                tabIndex={-1}
                onClick={() => loadRound(roundRef.current + 1)}
                className={`min-h-[54px] flex-1 rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none sm:text-lg ${
                  milestoneFocus === 0
                    ? 'scale-[1.03] border-sky-300 bg-emerald-400/25 text-white ring-2 ring-sky-300/80'
                    : 'border-white/25 bg-white/10 text-white/85'
                }`}
              >
                Keep Going
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={exitGame}
                className={`min-h-[54px] flex-1 rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none sm:text-lg ${
                  milestoneFocus === 1
                    ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/80'
                    : 'border-white/20 bg-white/8 text-white/80'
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
                Level {round} · Best streak{' '}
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
              key={isOvershoot ? `shake-${shakeKey}` : `bar-${round}-${boardVersion}`}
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

              <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap">
                {/* Large Equation + visual Dot Equation directly underneath */}
                <div
                  aria-live="polite"
                  className="flex min-h-[92px] min-w-[200px] flex-1 flex-col items-center justify-center gap-2 rounded-2xl bg-white/[0.04] px-4 py-2.5 text-center tabular-nums"
                >
                  {expressionText ? (
                    <p
                      className={`font-display text-3xl font-bold leading-tight tracking-wide sm:text-4xl ${
                        isCelebrate
                          ? 'animate-maketen-pop text-emerald-300'
                          : isOvershoot
                          ? 'text-rose-300'
                          : 'text-white'
                      }`}
                    >
                      {expressionText}{' '}
                      <span
                        className={
                          isCelebrate
                            ? 'text-emerald-300'
                            : isOvershoot
                            ? 'text-rose-300'
                            : 'text-amber-300'
                        }
                      >
                        = {target}
                      </span>
                    </p>
                  ) : (
                    <p className="text-base font-medium text-white/55 sm:text-lg">
                      Pick tiles, then press Enter
                    </p>
                  )}

                  {/* Dot equation matching the numbers above (e.g. ●● + ●●● = ●●●●●●) */}
                  <div
                    aria-label={
                      pickedValues.length > 0
                        ? `Dot equation for ${expressionText} equals ${target}`
                        : `${target} target guide dots`
                    }
                    className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5"
                  >
                    {pickedValues.map((val, idx) => {
                      const isNeg = val < 0;
                      const dotClass = isCelebrate
                        ? 'border-emerald-200 bg-emerald-300'
                        : isOvershoot
                        ? 'border-rose-300/90 bg-rose-400/60'
                        : isNeg
                        ? 'border-rose-300/85 bg-rose-400/25'
                        : 'border-white/90 bg-white/90';
                      return (
                        <React.Fragment key={`${idx}-${val}`}>
                          {idx > 0 && (
                            <span
                              className={`text-lg font-bold leading-none sm:text-xl ${
                                isCelebrate
                                  ? 'text-emerald-300'
                                  : isOvershoot
                                  ? 'text-rose-300'
                                  : isNeg
                                  ? 'text-rose-300'
                                  : 'text-white/80'
                              }`}
                            >
                              {isNeg ? '-' : '+'}
                            </span>
                          )}
                          {renderDotTerm(Math.abs(val), dotClass, 12)}
                        </React.Fragment>
                      );
                    })}

                    {pickedValues.length > 0 && (
                      <span
                        className={`text-lg font-bold leading-none sm:text-xl ${
                          isCelebrate
                            ? 'text-emerald-300'
                            : isOvershoot
                            ? 'text-rose-300'
                            : 'text-amber-300'
                        }`}
                      >
                        =
                      </span>
                    )}

                    {renderDotTerm(
                      target,
                      isCelebrate
                        ? 'border-emerald-200 bg-emerald-400'
                        : isOvershoot
                        ? 'border-rose-300/90 bg-rose-400/75'
                        : 'border-amber-300/85 bg-amber-300/75',
                      20
                    )}
                  </div>
                </div>

                {/* Large, obvious Target badge on the right side */}
                <div className="flex shrink-0 flex-col items-center justify-center rounded-2xl border-2 border-amber-300/65 bg-amber-400/15 px-4 py-2 tabular-nums sm:min-w-[104px] sm:px-5">
                  <span className="text-[10px] font-semibold tracking-widest text-amber-200/90 uppercase sm:text-xs">
                    Target
                  </span>
                  <span className="font-display text-4xl font-bold leading-none text-amber-300 sm:text-5xl">
                    {target}
                  </span>
                </div>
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

            {/* Compact 2x3 Number Tile Grid */}
            <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
              {tiles.map((tile, idx) => {
                const pickedOrder = pickedIds.indexOf(tile.id);
                const isPicked = pickedOrder !== -1;
                const isFirstPick = pickedIds.length === 0;
                const isFocused = phase === 'PLAYING' && playFocus === idx;
                const isNegative = tile.value < 0;
                const blockedFirstNegative = !isPicked && isFirstPick && isNegative;
                const hidePlus = isPicked ? pickedOrder === 0 : isFirstPick;

                return (
                  <button
                    key={`${round}-${boardVersion}-${tile.id}`}
                    type="button"
                    tabIndex={-1}
                    aria-disabled={isPicked || blockedFirstNegative}
                    onClick={() => {
                      playFocusRef.current = idx;
                      setPlayFocus(idx);
                      pickTile(idx);
                    }}
                    className={`relative flex min-h-[56px] items-center justify-center rounded-xl border-2 text-2xl font-semibold tabular-nums transition-transform focus:outline-none sm:min-h-[64px] sm:text-3xl ${
                      isPicked
                        ? 'border-white/10 bg-white/[0.03] text-white/25'
                        : blockedFirstNegative
                        ? 'border-white/10 bg-white/[0.03] text-white/30'
                        : isNegative
                        ? 'border-rose-300/45 bg-rose-500/15 text-rose-200'
                        : 'border-white/20 bg-white/[0.08] text-white'
                    } ${
                      isFocused
                        ? 'scale-[1.04] border-sky-300 bg-sky-400/20 text-white ring-2 ring-sky-300/80'
                        : ''
                    }`}
                  >
                    {formatTileLabel(tile.value, hidePlus)}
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

            {/* Navigable Reset, Equals (=), and Exit buttons aligned to the 3-column grid */}
            <div className="grid shrink-0 grid-cols-3 gap-2.5 sm:gap-3">
              <button
                type="button"
                tabIndex={-1}
                onClick={resetCurrentRound}
                className={`min-h-[46px] rounded-xl border px-4 text-sm font-medium transition-transform focus:outline-none sm:min-h-[50px] sm:text-base ${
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
                aria-label="Enter — check equation"
                onClick={() => {
                  playFocusRef.current = 7;
                  setPlayFocus(7);
                  submitEquation();
                }}
                className={`min-h-[46px] rounded-xl border-2 px-4 text-base font-semibold tracking-wide transition-transform focus:outline-none sm:min-h-[50px] sm:text-lg ${
                  pickedIds.length > 0
                    ? 'border-emerald-300/70 bg-emerald-500/25 text-emerald-100'
                    : 'border-white/20 bg-white/[0.06] text-white/55'
                } ${
                  phase === 'PLAYING' && playFocus === 7
                    ? 'scale-[1.04] border-sky-300 bg-emerald-400/35 text-white ring-2 ring-sky-300/85'
                    : ''
                }`}
              >
                Enter
              </button>

              <button
                type="button"
                tabIndex={-1}
                onClick={exitGame}
                className={`min-h-[46px] rounded-xl border px-4 text-sm font-medium transition-transform focus:outline-none sm:min-h-[50px] sm:text-base ${
                  phase === 'PLAYING' && playFocus === 8
                    ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/75'
                    : 'border-white/18 bg-white/8 text-white/85'
                }`}
              >
                Exit
              </button>
            </div>
          </div>
        )}
        {isPaused && (
          <ArcadePauseOverlay
            title="Make 10"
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
  }
);

MakeTenOverlay.displayName = 'MakeTenOverlay';
