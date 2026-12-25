import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArcadeGameRecord,
  getArcadeGameRecord,
  getArcadeRecentNames,
  MAX_PLAYER_NAME_LENGTH,
  recordArcadeScore,
  recordMemoryMatchBestMoves,
  sanitizePlayerName,
} from '../utils/arcadeScores';
import {
  activateTextInputEdit,
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  shouldUseReadOnlyNavigationGuard,
  unlockTextInputOnPointerDown,
} from '../utils/tvTextInput';
import { MEMORY_ICON_DEFS, MemoryCardIcon, MemoryIconDef } from './MemoryMatchIcons';
import { ArcadePauseOverlay, PauseMenuOption } from './ArcadePauseOverlay';

const PAUSE_OPTIONS: readonly PauseMenuOption[] = [
  { id: 'continue', label: 'Continue' },
  { id: 'restart', label: 'Restart Round' },
  { id: 'exit', label: 'Exit' },
];

export type MemoryMatchDirection = 'up' | 'down' | 'left' | 'right';

export interface MemoryMatchHandle {
  handleDirection: (dir: MemoryMatchDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface MemoryMatchOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

type GamePhase = 'START' | 'PLAYING' | 'ROUND_COMPLETE' | 'GAME_COMPLETE';
type PlayerMode = 1 | 2;

interface LevelConfig {
  level: number;
  cols: 4 | 5 | 6;
  rows: 3 | 4 | 5 | 6;
  gridClass: string;
  cardHeightClass: string;
}

// Alternating extra vertical row then horizontal column while keeping card counts
// strictly even (valid pairs) and large/visible on TV screens.
const MEMORY_LEVELS: readonly LevelConfig[] = [
  { level: 1, cols: 4, rows: 3, gridClass: 'grid-cols-4', cardHeightClass: 'h-[92px] sm:h-[112px]' },
  { level: 2, cols: 4, rows: 4, gridClass: 'grid-cols-4', cardHeightClass: 'h-[80px] sm:h-[94px]' },
  { level: 3, cols: 5, rows: 4, gridClass: 'grid-cols-5', cardHeightClass: 'h-[76px] sm:h-[88px]' },
  { level: 4, cols: 6, rows: 4, gridClass: 'grid-cols-6', cardHeightClass: 'h-[70px] sm:h-[82px]' },
  { level: 5, cols: 6, rows: 5, gridClass: 'grid-cols-6', cardHeightClass: 'h-[58px] sm:h-[70px]' },
  { level: 6, cols: 6, rows: 6, gridClass: 'grid-cols-6', cardHeightClass: 'h-[50px] sm:h-[60px]' },
];

const MISMATCH_REVEAL_MS = 900;
const SPARK_CLASSES = [
  'animate-maketen-spark-a bg-amber-300',
  'animate-maketen-spark-b bg-emerald-300',
  'animate-maketen-spark-c bg-sky-300',
  'animate-maketen-spark-d bg-amber-200',
  'animate-maketen-spark-e bg-pink-300',
  'animate-maketen-spark-f bg-yellow-300',
];

interface CardItem {
  uid: number;
  iconId: string;
  label: string;
  bgClass: string;
  borderClass: string;
}

type StartFocus =
  | { kind: 'mode'; value: PlayerMode }
  | { kind: 'p1_quick'; index: number }
  | { kind: 'p1_input' }
  | { kind: 'p2_quick'; index: number }
  | { kind: 'p2_input' }
  | { kind: 'start' }
  | { kind: 'exit' };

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

function buildShuffledDeck(level: LevelConfig): CardItem[] {
  const pairCount = (level.cols * level.rows) / 2;
  const chosenIcons: MemoryIconDef[] = shuffleArray([...MEMORY_ICON_DEFS]).slice(0, pairCount);
  const deck: CardItem[] = [];
  let uid = 0;
  for (const icon of chosenIcons) {
    deck.push({
      uid: uid++,
      iconId: icon.id,
      label: icon.label,
      bgClass: icon.bgClass,
      borderClass: icon.borderClass,
    });
    deck.push({
      uid: uid++,
      iconId: icon.id,
      label: icon.label,
      bgClass: icon.bgClass,
      borderClass: icon.borderClass,
    });
  }
  return shuffleArray(deck);
}

function focusEquals(a: StartFocus, b: StartFocus): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'mode' && b.kind === 'mode') return a.value === b.value;
  if (a.kind === 'p1_quick' && b.kind === 'p1_quick') return a.index === b.index;
  if (a.kind === 'p2_quick' && b.kind === 'p2_quick') return a.index === b.index;
  return true;
}

export const MemoryMatchOverlay = forwardRef<
  MemoryMatchHandle,
  MemoryMatchOverlayProps
>(({ onBackToArcade, onScoreSaved }, ref) => {
  const p1InputRef = useRef<HTMLInputElement | null>(null);
  const p2InputRef = useRef<HTMLInputElement | null>(null);

  // Mutable gameplay state lives in refs so fast D-pad presses never desync
  const phaseRef = useRef<GamePhase>('START');
  const modeRef = useRef<PlayerMode>(1);
  const levelIdxRef = useRef<number>(0);
  const cardsRef = useRef<CardItem[]>([]);
  const flippedRef = useRef<number[]>([]); // card indices currently revealed (0..2)
  const matchedRef = useRef<Set<number>>(new Set());
  const lockedRef = useRef<boolean>(false);
  const movesRef = useRef<number>(0);
  const totalMovesRef = useRef<number>(0);
  const currentPlayerRef = useRef<0 | 1>(0);
  const roundMatchesRef = useRef<[number, number]>([0, 0]);
  const totalMatchesRef = useRef<[number, number]>([0, 0]);
  const roundWinsRef = useRef<[number, number]>([0, 0]);
  const clearedRoundsRef = useRef<number>(0);
  const runScoreCommittedRef = useRef<boolean>(false);
  const p1NameRef = useRef<string>('');
  const p2NameRef = useRef<string>('');
  const cardFocusRef = useRef<number>(0);
  const playExitFocusedRef = useRef<boolean>(false);
  const roundFocusRef = useRef<0 | 1>(0);
  const endFocusRef = useRef<0 | 1>(0);
  const startFocusRef = useRef<StartFocus>({ kind: 'start' });
  const mismatchTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const isPausedRef = useRef<boolean>(false);
  const pauseFocusRef = useRef<number>(0);
  const pendingMismatchFlipRef = useRef<boolean>(false);

  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  // Minimal React state for discrete visual updates
  const [phase, setPhase] = useState<GamePhase>('START');
  const [mode, setMode] = useState<PlayerMode>(1);
  const [levelIdx, setLevelIdx] = useState<number>(0);
  const [cards, setCards] = useState<CardItem[]>([]);
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);
  const [matchedIndices, setMatchedIndices] = useState<number[]>([]);
  const [moves, setMoves] = useState<number>(0);
  const [totalMoves, setTotalMoves] = useState<number>(0);
  const [currentPlayer, setCurrentPlayer] = useState<0 | 1>(0);
  const [roundMatches, setRoundMatches] = useState<[number, number]>([0, 0]);
  const [totalMatches, setTotalMatches] = useState<[number, number]>([0, 0]);
  const [roundWins, setRoundWins] = useState<[number, number]>([0, 0]);
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord('memory_match')
  );
  const [recentNames, setRecentNames] = useState<string[]>(() =>
    getArcadeRecentNames()
  );
  const [p1Name, setP1Name] = useState<string>(() => getArcadeRecentNames()[0] ?? '');
  const [p2Name, setP2Name] = useState<string>(() => getArcadeRecentNames()[1] ?? '');
  const [startFocus, setStartFocus] = useState<StartFocus>({ kind: 'start' });
  const [cardFocus, setCardFocus] = useState<number>(0);
  const [playExitFocused, setPlayExitFocused] = useState<boolean>(false);
  const [roundFocus, setRoundFocus] = useState<0 | 1>(0);
  const [endFocus, setEndFocus] = useState<0 | 1>(0);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [sparkKey, setSparkKey] = useState<number>(0);
  const [lastMatchPair, setLastMatchPair] = useState<number[]>([]);
  const [new4x3Best, setNew4x3Best] = useState<boolean>(false);
  const [completedAllMsg, setCompletedAllMsg] = useState<string>('');
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [pauseFocus, setPauseFocus] = useState<number>(0);

  const recentNamesRef = useRef(recentNames);
  recentNamesRef.current = recentNames;
  p1NameRef.current = p1Name;
  p2NameRef.current = p2Name;

  const getPlayerLabel = useCallback((idx: 0 | 1) => {
    const raw = idx === 0 ? p1NameRef.current : p2NameRef.current;
    return sanitizePlayerName(raw) || (idx === 0 ? 'Player 1' : 'Player 2');
  }, []);

  const clearTimers = useCallback(() => {
    if (mismatchTimerRef.current !== null) {
      window.clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
    }
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }, []);

  const blurInputsClean = useCallback(() => {
    const el1 = p1InputRef.current;
    if (el1) {
      armTextInputBorderOnly(el1);
      if (document.activeElement === el1) el1.blur();
    }
    const el2 = p2InputRef.current;
    if (el2) {
      armTextInputBorderOnly(el2);
      if (document.activeElement === el2) el2.blur();
    }
  }, []);

  const showBriefNote = useCallback((msg: string, ms = 1350) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setStatusNote(msg);
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setStatusNote(null);
    }, ms);
  }, []);

  const startLevel = useCallback(
    (nextLevelIdx: number) => {
      clearTimers();
      blurInputsClean();
      const level = MEMORY_LEVELS[nextLevelIdx];
      const deck = buildShuffledDeck(level);

      levelIdxRef.current = nextLevelIdx;
      cardsRef.current = deck;
      flippedRef.current = [];
      matchedRef.current = new Set();
      lockedRef.current = false;
      movesRef.current = 0;
      currentPlayerRef.current = 0;
      roundMatchesRef.current = [0, 0];
      cardFocusRef.current = 0;
      playExitFocusedRef.current = false;
      phaseRef.current = 'PLAYING';

      setLevelIdx(nextLevelIdx);
      setCards(deck);
      setFlippedIndices([]);
      setMatchedIndices([]);
      setMoves(0);
      setCurrentPlayer(0);
      setRoundMatches([0, 0]);
      setCardFocus(0);
      setPlayExitFocused(false);
      setStatusNote(null);
      setLastMatchPair([]);
      setNew4x3Best(false);
      setPhase('PLAYING');
    },
    [clearTimers, blurInputsClean]
  );

  const commitRunToLeaderboard = useCallback(() => {
    if (runScoreCommittedRef.current || clearedRoundsRef.current <= 0) return;
    runScoreCommittedRef.current = true;
    const cleared = clearedRoundsRef.current;
    let winnerName = getPlayerLabel(0);
    if (modeRef.current === 2) {
      const [w0, w1] = roundWinsRef.current;
      const [t0, t1] = totalMatchesRef.current;
      if (w1 > w0 || (w1 === w0 && t1 > t0)) {
        winnerName = getPlayerLabel(1);
      }
    }
    const res = recordArcadeScore('memory_match', winnerName, cleared);
    setRecord(res.record);
    setRecentNames(res.recentNames);
    recentNamesRef.current = res.recentNames;
    onScoreSavedRef.current?.(res.record);
  }, [getPlayerLabel]);

  const startNewGame = useCallback(() => {
    totalMovesRef.current = 0;
    totalMatchesRef.current = [0, 0];
    roundWinsRef.current = [0, 0];
    clearedRoundsRef.current = 0;
    runScoreCommittedRef.current = false;
    setTotalMoves(0);
    setTotalMatches([0, 0]);
    setRoundWins([0, 0]);
    setCompletedAllMsg('');
    startLevel(0);
  }, [startLevel]);

  const exitGame = useCallback(() => {
    isPausedRef.current = false;
    setIsPaused(false);
    pendingMismatchFlipRef.current = false;
    clearTimers();
    blurInputsClean();
    commitRunToLeaderboard();
    onBackToArcadeRef.current();
  }, [clearTimers, blurInputsClean, commitRunToLeaderboard]);

  const finishMismatchFlip = useCallback(() => {
    pendingMismatchFlipRef.current = false;
    flippedRef.current = [];
    lockedRef.current = false;
    setFlippedIndices([]);
    setStatusNote(null);
    if (modeRef.current === 2) {
      const nextPlayer: 0 | 1 = currentPlayerRef.current === 0 ? 1 : 0;
      currentPlayerRef.current = nextPlayer;
      setCurrentPlayer(nextPlayer);
    }
  }, []);

  const openPause = useCallback(() => {
    if (phaseRef.current !== 'PLAYING') return;
    if (mismatchTimerRef.current !== null) {
      window.clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
      pendingMismatchFlipRef.current = true;
    }
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    pauseFocusRef.current = 0;
    setPauseFocus(0);
    isPausedRef.current = true;
    setIsPaused(true);
  }, []);

  useEffect(() => {
    const suspendForBackground = () => {
      if (mismatchTimerRef.current !== null) {
        window.clearTimeout(mismatchTimerRef.current);
        mismatchTimerRef.current = null;
        pendingMismatchFlipRef.current = true;
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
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
      if (mismatchTimerRef.current !== null) {
        window.clearTimeout(mismatchTimerRef.current);
        mismatchTimerRef.current = null;
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      p1InputRef.current = null;
      p2InputRef.current = null;
      cardsRef.current = [];
      flippedRef.current = [];
      matchedRef.current.clear();
      pendingMismatchFlipRef.current = false;
    };
  }, [openPause]);

  const closePause = useCallback(() => {
    if (!isPausedRef.current) return;
    isPausedRef.current = false;
    setIsPaused(false);
    if (pendingMismatchFlipRef.current) {
      finishMismatchFlip();
    }
  }, [finishMismatchFlip]);

  const handlePauseSelect = useCallback(
    (id: PauseMenuOption['id']) => {
      if (id === 'continue') {
        closePause();
      } else if (id === 'restart') {
        isPausedRef.current = false;
        setIsPaused(false);
        pendingMismatchFlipRef.current = false;
        startLevel(levelIdxRef.current);
      } else if (id === 'exit') {
        exitGame();
      }
    },
    [closePause, startLevel, exitGame]
  );

  const returnToStart = useCallback(() => {
    clearTimers();
    blurInputsClean();
    commitRunToLeaderboard();
    const names = getArcadeRecentNames();
    setRecentNames(names);
    recentNamesRef.current = names;
    setRecord(getArcadeGameRecord('memory_match'));
    startFocusRef.current = { kind: 'start' };
    setStartFocus({ kind: 'start' });
    phaseRef.current = 'START';
    setPhase('START');
    setStatusNote(null);
  }, [clearTimers, blurInputsClean, commitRunToLeaderboard]);

  const saveProgressOnRoundClear = useCallback(
    (clearedRoundNumber: number, movesInRound: number) => {
      clearedRoundsRef.current = clearedRoundNumber;
      let latestRecord = getArcadeGameRecord('memory_match');
      if (clearedRoundNumber === 1) {
        const prevBest = latestRecord.bestMoves4x3;
        if (prevBest === undefined || movesInRound < prevBest) {
          setNew4x3Best(true);
        }
        latestRecord = recordMemoryMatchBestMoves(movesInRound);
        setRecord(latestRecord);
        onScoreSavedRef.current?.(latestRecord);
      }
      if (clearedRoundNumber >= MEMORY_LEVELS.length) {
        commitRunToLeaderboard();
      }
    },
    [commitRunToLeaderboard]
  );

  const flipCard = useCallback(
    (idx: number) => {
      if (phaseRef.current !== 'PLAYING' || lockedRef.current) return;
      const deck = cardsRef.current;
      if (!deck[idx]) return;
      if (matchedRef.current.has(idx)) return;
      if (flippedRef.current.includes(idx)) return;

      const nextFlipped = [...flippedRef.current, idx];
      flippedRef.current = nextFlipped;
      setFlippedIndices(nextFlipped);

      if (nextFlipped.length < 2) {
        return;
      }

      const [firstIdx, secondIdx] = nextFlipped;
      const firstCard = deck[firstIdx];
      const secondCard = deck[secondIdx];
      const nextMoves = movesRef.current + 1;
      movesRef.current = nextMoves;
      totalMovesRef.current += 1;
      setMoves(nextMoves);
      setTotalMoves(totalMovesRef.current);

      if (firstCard.iconId === secondCard.iconId) {
        const nextMatched = new Set(matchedRef.current);
        nextMatched.add(firstIdx);
        nextMatched.add(secondIdx);
        matchedRef.current = nextMatched;
        flippedRef.current = [];

        const activeP = currentPlayerRef.current;
        const nextRoundMatches: [number, number] = [
          roundMatchesRef.current[0],
          roundMatchesRef.current[1],
        ];
        nextRoundMatches[activeP] += 1;
        roundMatchesRef.current = nextRoundMatches;

        const nextTotalMatches: [number, number] = [
          totalMatchesRef.current[0],
          totalMatchesRef.current[1],
        ];
        nextTotalMatches[activeP] += 1;
        totalMatchesRef.current = nextTotalMatches;

        setMatchedIndices(Array.from(nextMatched));
        setFlippedIndices([]);
        setRoundMatches(nextRoundMatches);
        setTotalMatches(nextTotalMatches);
        setLastMatchPair([firstIdx, secondIdx]);
        setSparkKey((k) => k + 1);

        const level = MEMORY_LEVELS[levelIdxRef.current];
        const totalPairs = (level.cols * level.rows) / 2;
        if (nextMatched.size >= totalPairs * 2) {
          // Round completed!
          const clearedRoundNumber = levelIdxRef.current + 1;
          const nextRoundWins: [number, number] = [
            roundWinsRef.current[0],
            roundWinsRef.current[1],
          ];
          if (modeRef.current === 2) {
            if (nextRoundMatches[0] > nextRoundMatches[1]) {
              nextRoundWins[0] += 1;
            } else if (nextRoundMatches[1] > nextRoundMatches[0]) {
              nextRoundWins[1] += 1;
            }
            roundWinsRef.current = nextRoundWins;
            setRoundWins(nextRoundWins);
          }

          saveProgressOnRoundClear(clearedRoundNumber, nextMoves);

          if (levelIdxRef.current >= MEMORY_LEVELS.length - 1) {
            const p1 = getPlayerLabel(0);
            const p2 = getPlayerLabel(1);
            if (modeRef.current === 2) {
              if (nextRoundWins[0] > nextRoundWins[1]) {
                setCompletedAllMsg(`${p1} wins! (${nextRoundWins[0]}–${nextRoundWins[1]} rounds)`);
              } else if (nextRoundWins[1] > nextRoundWins[0]) {
                setCompletedAllMsg(`${p2} wins! (${nextRoundWins[1]}–${nextRoundWins[0]} rounds)`);
              } else if (nextTotalMatches[0] > nextTotalMatches[1]) {
                setCompletedAllMsg(`${p1} wins on total matches! (${nextTotalMatches[0]}–${nextTotalMatches[1]})`);
              } else if (nextTotalMatches[1] > nextTotalMatches[0]) {
                setCompletedAllMsg(`${p2} wins on total matches! (${nextTotalMatches[1]}–${nextTotalMatches[0]})`);
              } else {
                setCompletedAllMsg(`It's a tie! Great teamwork!`);
              }
            } else {
              setCompletedAllMsg(`${p1} cleared all ${MEMORY_LEVELS.length} levels in ${totalMovesRef.current} moves!`);
            }
            endFocusRef.current = 0;
            setEndFocus(0);
            phaseRef.current = 'GAME_COMPLETE';
            setPhase('GAME_COMPLETE');
            setStatusNote(null);
          } else {
            roundFocusRef.current = 0;
            setRoundFocus(0);
            phaseRef.current = 'ROUND_COMPLETE';
            setPhase('ROUND_COMPLETE');
            setStatusNote(null);
          }
          return;
        }

        if (modeRef.current === 2) {
          showBriefNote(`Match! ${getPlayerLabel(activeP)} goes again!`);
        } else {
          showBriefNote('Nice match!');
        }
        return;
      }

      // Mismatch: show both faces briefly (~900ms), lock input, then flip back down
      lockedRef.current = true;
      setStatusNote(
        modeRef.current === 2 ? 'No match — switching turns' : 'Try again!'
      );
      mismatchTimerRef.current = window.setTimeout(() => {
        mismatchTimerRef.current = null;
        flippedRef.current = [];
        lockedRef.current = false;
        setFlippedIndices([]);
        setStatusNote(null);
        if (modeRef.current === 2) {
          const nextPlayer: 0 | 1 = currentPlayerRef.current === 0 ? 1 : 0;
          currentPlayerRef.current = nextPlayer;
          setCurrentPlayer(nextPlayer);
        }
      }, MISMATCH_REVEAL_MS);
    },
    [getPlayerLabel, saveProgressOnRoundClear, showBriefNote]
  );

  // Ordered focus list for the Start screen so every control is reachable with D-pad
  const getStartFocusList = useCallback((): StartFocus[] => {
    const list: StartFocus[] = [
      { kind: 'mode', value: 1 },
      { kind: 'mode', value: 2 },
    ];
    const quickCount = Math.min(recentNamesRef.current.length, 4);
    for (let i = 0; i < quickCount; i++) {
      list.push({ kind: 'p1_quick', index: i });
    }
    list.push({ kind: 'p1_input' });
    if (modeRef.current === 2) {
      for (let i = 0; i < quickCount; i++) {
        list.push({ kind: 'p2_quick', index: i });
      }
      list.push({ kind: 'p2_input' });
    }
    list.push({ kind: 'start' });
    list.push({ kind: 'exit' });
    return list;
  }, []);

  const handleDirection = useCallback(
    (dir: MemoryMatchDirection) => {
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
        const list = getStartFocusList();
        let idx = list.findIndex((item) => focusEquals(item, startFocusRef.current));
        if (idx === -1) idx = list.length - 2; // Start button
        if (dir === 'right' || dir === 'down') {
          idx = (idx + 1) % list.length;
        } else if (dir === 'left' || dir === 'up') {
          idx = (idx - 1 + list.length) % list.length;
        }
        const nextFocus = list[idx];
        startFocusRef.current = nextFocus;
        setStartFocus(nextFocus);
        return;
      }

      if (currentPhase === 'ROUND_COMPLETE') {
        const next: 0 | 1 = roundFocusRef.current === 0 ? 1 : 0;
        roundFocusRef.current = next;
        setRoundFocus(next);
        return;
      }

      if (currentPhase === 'GAME_COMPLETE') {
        const next: 0 | 1 = endFocusRef.current === 0 ? 1 : 0;
        endFocusRef.current = next;
        setEndFocus(next);
        return;
      }

      if (currentPhase !== 'PLAYING' || lockedRef.current) return;

      const level = MEMORY_LEVELS[levelIdxRef.current];
      const cols = level.cols;
      const rows = level.rows;
      const totalCards = cols * rows;

      if (playExitFocusedRef.current) {
        if (dir === 'up') {
          playExitFocusedRef.current = false;
          setPlayExitFocused(false);
        }
        return;
      }

      const cur = cardFocusRef.current;
      const r = Math.floor(cur / cols);
      const c = cur % cols;
      let next = cur;

      if (dir === 'left' && c > 0) next = cur - 1;
      else if (dir === 'right' && c < cols - 1) next = cur + 1;
      else if (dir === 'up' && r > 0) next = cur - cols;
      else if (dir === 'down') {
        if (r < rows - 1) {
          next = Math.min(totalCards - 1, cur + cols);
        } else {
          playExitFocusedRef.current = true;
          setPlayExitFocused(true);
          return;
        }
      }

      if (next !== cur) {
        cardFocusRef.current = next;
        setCardFocus(next);
      }
    },
    [getStartFocusList]
  );

  const handleConfirm = useCallback(() => {
    if (isPausedRef.current) {
      const option = PAUSE_OPTIONS[pauseFocusRef.current];
      if (option) handlePauseSelect(option.id);
      return;
    }

    const currentPhase = phaseRef.current;

    if (currentPhase === 'START') {
      const f = startFocusRef.current;
      if (f.kind === 'mode') {
        modeRef.current = f.value;
        setMode(f.value);
      } else if (f.kind === 'p1_quick') {
        const chosen = recentNamesRef.current[f.index];
        if (chosen) {
          p1NameRef.current = chosen;
          setP1Name(chosen);
        }
      } else if (f.kind === 'p1_input') {
        if (p1InputRef.current) {
          activateTextInputEdit(p1InputRef.current);
        }
      } else if (f.kind === 'p2_quick') {
        const chosen = recentNamesRef.current[f.index];
        if (chosen) {
          p2NameRef.current = chosen;
          setP2Name(chosen);
        }
      } else if (f.kind === 'p2_input') {
        if (p2InputRef.current) {
          activateTextInputEdit(p2InputRef.current);
        }
      } else if (f.kind === 'start') {
        startNewGame();
      } else if (f.kind === 'exit') {
        exitGame();
      }
      return;
    }

    if (currentPhase === 'ROUND_COMPLETE') {
      if (roundFocusRef.current === 0) {
        startLevel(levelIdxRef.current + 1);
      } else {
        exitGame();
      }
      return;
    }

    if (currentPhase === 'GAME_COMPLETE') {
      if (endFocusRef.current === 0) {
        returnToStart();
      } else {
        exitGame();
      }
      return;
    }

    if (currentPhase === 'PLAYING') {
      if (playExitFocusedRef.current) {
        exitGame();
        return;
      }
      flipCard(cardFocusRef.current);
    }
  }, [startNewGame, startLevel, returnToStart, exitGame, flipCard, handlePauseSelect]);

  const handleBack = useCallback(() => {
    const el1 = p1InputRef.current;
    if (el1 && isActivelyEditingTextElement(el1)) {
      armTextInputBorderOnly(el1);
      el1.blur();
      return;
    }
    const el2 = p2InputRef.current;
    if (el2 && isActivelyEditingTextElement(el2)) {
      armTextInputBorderOnly(el2);
      el2.blur();
      return;
    }
    if (isPausedRef.current) {
      closePause();
      return;
    }
    if (phaseRef.current === 'PLAYING') {
      openPause();
    }
  }, [closePause, openPause]);

  const handleHome = useCallback((): boolean => {
    const el1 = p1InputRef.current;
    if (el1 && isActivelyEditingTextElement(el1)) {
      armTextInputBorderOnly(el1);
      el1.blur();
      return true;
    }
    const el2 = p2InputRef.current;
    if (el2 && isActivelyEditingTextElement(el2)) {
      armTextInputBorderOnly(el2);
      el2.blur();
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

  // Sync TV-safe readonly border-only focus when D-pad rests on player name inputs
  useEffect(() => {
    if (phase !== 'START') return;
    const el1 = p1InputRef.current;
    const el2 = p2InputRef.current;
    if (startFocus.kind === 'p1_input' && el1) {
      if (document.activeElement !== el1) {
        armTextInputBorderOnly(el1);
        el1.focus({ preventScroll: true });
      }
    } else if (el1 && document.activeElement === el1) {
      armTextInputBorderOnly(el1);
      el1.blur();
    }
    if (startFocus.kind === 'p2_input' && el2) {
      if (document.activeElement !== el2) {
        armTextInputBorderOnly(el2);
        el2.focus({ preventScroll: true });
      }
    } else if (el2 && document.activeElement === el2) {
      armTextInputBorderOnly(el2);
      el2.blur();
    }
  }, [phase, startFocus]);

  useEffect(() => {
    try {
      window.AmbientHomeGuard?.setGameModalActive?.(true);
    } catch {
      // Ignore native bridge errors
    }
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const currentLevel = MEMORY_LEVELS[levelIdx];
  const totalPairs = (currentLevel.cols * currentLevel.rows) / 2;
  const matchedPairs = Math.floor(matchedIndices.length / 2);
  const flippedSet = useMemo(() => new Set(flippedIndices), [flippedIndices]);
  const matchedSet = useMemo(() => new Set(matchedIndices), [matchedIndices]);
  const lastMatchSet = useMemo(() => new Set(lastMatchPair), [lastMatchPair]);
  const visibleQuickNames = recentNames.slice(0, 4);

  const p1Display = getPlayerLabel(0);
  const p2Display = getPlayerLabel(1);

  return (
    <div className="tv-surface relative flex w-full max-w-[780px] flex-col gap-3 rounded-3xl border border-white/15 bg-[#0A0D13]/96 p-4 text-white shadow-2xl sm:gap-4 sm:p-6">
      {/* Compact Header HUD */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-xl font-light tracking-tight text-white sm:text-2xl">
          Memory Match
        </h2>

        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs tabular-nums sm:text-sm">
          <span className="text-white/60">
            Round <span className="font-medium text-white">{levelIdx + 1}/{MEMORY_LEVELS.length}</span>
          </span>
          <span className="text-white/60">
            Pairs <span className="font-medium text-emerald-300">{matchedPairs}/{totalPairs}</span>
          </span>
          <span className="text-white/60">
            Moves <span className="font-medium text-white">{moves}</span>
          </span>
          {record.bestMoves4x3 !== undefined && (
            <span className="text-white/60">
              Best 4×3 <span className="font-medium text-amber-300">{record.bestMoves4x3}</span>
            </span>
          )}
          <span className="text-white/60">
            Best <span className="font-medium text-amber-300">{record.highScore}</span>
          </span>
        </div>
      </div>

      {phase === 'START' ? (
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-stretch sm:gap-5 sm:p-5">
          <div className="flex flex-1 flex-col gap-3">
            <div>
              <p className="font-display text-3xl font-semibold tracking-tight text-sky-300 sm:text-4xl">
                Memory Match
              </p>
              <p className="mt-1 text-xs text-white/70 sm:text-sm">
                D-pad to move · OK to flip
              </p>
              <p className="mt-0.5 text-xs text-white/50 tabular-nums">
                {MEMORY_LEVELS.length} levels (4×3 to 6×6)
                {record.bestMoves4x3 !== undefined ? ` · Best 4×3: ${record.bestMoves4x3} moves` : ''}
              </p>
            </div>

            {/* 1 Player / 2 Players selector */}
            <div className="flex items-center gap-2.5">
              {([1, 2] as const).map((val) => {
                const isSelected = mode === val;
                const isFocused = startFocus.kind === 'mode' && startFocus.value === val;
                return (
                  <button
                    key={val}
                    type="button"
                    tabIndex={-1}
                    onClick={() => {
                      modeRef.current = val;
                      setMode(val);
                      startFocusRef.current = { kind: 'mode', value: val };
                      setStartFocus({ kind: 'mode', value: val });
                    }}
                    className={`min-h-[42px] flex-1 rounded-xl border px-3 text-sm font-medium transition-colors focus:outline-none ${
                      isFocused
                        ? 'border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/70'
                        : isSelected
                        ? 'border-white/55 bg-white/16 text-white'
                        : 'border-white/15 bg-white/6 text-white/70'
                    }`}
                  >
                    {val === 1 ? '1 Player' : '2 Players'}
                  </button>
                );
              })}
            </div>

            {/* Player 1 Name Picker */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-sky-200/85">
                {mode === 2 ? 'Player 1' : 'Player'}
              </span>
              {visibleQuickNames.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {visibleQuickNames.map((name, idx) => {
                    const isFocused =
                      startFocus.kind === 'p1_quick' && startFocus.index === idx;
                    const isActive = p1Name === name;
                    return (
                      <button
                        key={`p1-${name}`}
                        type="button"
                        tabIndex={-1}
                        onClick={() => {
                          p1NameRef.current = name;
                          setP1Name(name);
                        }}
                        className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                          isFocused
                            ? 'border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/70'
                            : isActive
                            ? 'border-sky-300/70 bg-sky-400/15 text-sky-100'
                            : 'border-white/15 bg-white/6 text-white/75'
                        }`}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              )}
              <input
                ref={p1InputRef}
                type="text"
                maxLength={MAX_PLAYER_NAME_LENGTH}
                value={p1Name}
                readOnly={shouldUseReadOnlyNavigationGuard()}
                placeholder="Player 1"
                aria-label="Player 1 name"
                onPointerDown={(e) => unlockTextInputOnPointerDown(e.currentTarget)}
                onFocus={() => {
                  startFocusRef.current = { kind: 'p1_input' };
                  setStartFocus({ kind: 'p1_input' });
                }}
                onChange={(e) => {
                  p1NameRef.current = e.target.value;
                  setP1Name(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.repeat && isActivelyEditingTextElement(e.currentTarget)) {
                      armTextInputBorderOnly(e.currentTarget);
                      e.currentTarget.blur();
                      startFocusRef.current = { kind: 'start' };
                      setStartFocus({ kind: 'start' });
                    }
                  }
                }}
                className={`min-h-[40px] w-full rounded-xl border bg-white/8 px-3 text-sm text-white placeholder-white/40 focus:outline-none ${
                  startFocus.kind === 'p1_input'
                    ? 'border-sky-300 ring-2 ring-sky-300/60'
                    : 'border-white/18'
                }`}
              />
            </div>

            {/* Player 2 Name Picker (only in 2-Player mode) */}
            {mode === 2 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-amber-200/90">
                  Player 2
                </span>
                {visibleQuickNames.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {visibleQuickNames.map((name, idx) => {
                      const isFocused =
                        startFocus.kind === 'p2_quick' && startFocus.index === idx;
                      const isActive = p2Name === name;
                      return (
                        <button
                          key={`p2-${name}`}
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            p2NameRef.current = name;
                            setP2Name(name);
                          }}
                          className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                            isFocused
                              ? 'border-amber-300 bg-amber-400/25 text-white ring-2 ring-amber-300/70'
                              : isActive
                              ? 'border-amber-300/70 bg-amber-400/15 text-amber-100'
                              : 'border-white/15 bg-white/6 text-white/75'
                          }`}
                        >
                          {name}
                        </button>
                      );
                    })}
                  </div>
                )}
                <input
                  ref={p2InputRef}
                  type="text"
                  maxLength={MAX_PLAYER_NAME_LENGTH}
                  value={p2Name}
                  readOnly={shouldUseReadOnlyNavigationGuard()}
                  placeholder="Player 2"
                  aria-label="Player 2 name"
                  onPointerDown={(e) => unlockTextInputOnPointerDown(e.currentTarget)}
                  onFocus={() => {
                    startFocusRef.current = { kind: 'p2_input' };
                    setStartFocus({ kind: 'p2_input' });
                  }}
                  onChange={(e) => {
                    p2NameRef.current = e.target.value;
                    setP2Name(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!e.repeat && isActivelyEditingTextElement(e.currentTarget)) {
                        armTextInputBorderOnly(e.currentTarget);
                        e.currentTarget.blur();
                        startFocusRef.current = { kind: 'start' };
                        setStartFocus({ kind: 'start' });
                      }
                    }
                  }}
                  className={`min-h-[40px] w-full rounded-xl border bg-white/8 px-3 text-sm text-white placeholder-white/40 focus:outline-none ${
                    startFocus.kind === 'p2_input'
                      ? 'border-amber-300 ring-2 ring-amber-300/60'
                      : 'border-white/18'
                  }`}
                />
              </div>
            )}

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                tabIndex={-1}
                onClick={startNewGame}
                className={`min-h-[48px] flex-1 rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none ${
                  startFocus.kind === 'start'
                    ? 'scale-[1.02] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/70'
                    : 'border-white/20 bg-white/8 text-white/85'
                }`}
              >
                Start
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={exitGame}
                className={`min-h-[48px] flex-1 rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none ${
                  startFocus.kind === 'exit'
                    ? 'scale-[1.02] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/70'
                    : 'border-white/20 bg-white/8 text-white/80'
                }`}
              >
                Exit
              </button>
            </div>
          </div>

          {/* Leaderboard panel */}
          <div className="flex min-h-0 max-h-[300px] w-full flex-col border-t border-white/12 pt-3 sm:w-[235px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-xs font-medium tracking-wide text-white/75 uppercase">
                Leaderboard
              </span>
              <span className="text-xs text-white/45 tabular-nums">
                Rounds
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
                    className="flex items-center justify-between gap-2 py-1.5 text-xs tabular-nums sm:text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`w-5 shrink-0 text-right ${
                          idx === 0 ? 'font-semibold text-amber-300' : 'text-white/45'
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
      ) : phase === 'ROUND_COMPLETE' ? (
        <div className="relative flex flex-col items-center gap-5 overflow-hidden rounded-2xl border border-emerald-300/35 bg-emerald-500/10 px-6 py-10 text-center">
          <div
            key={`round-sparks-${sparkKey}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            {SPARK_CLASSES.map((cls, i) => (
              <span key={i} className={`absolute h-3 w-3 rounded-full ${cls}`} />
            ))}
          </div>

          <div className="flex flex-col items-center gap-2">
            <p className="animate-maketen-pop font-display text-3xl font-semibold tracking-tight text-emerald-200 sm:text-4xl">
              {mode === 2
                ? roundMatches[0] > roundMatches[1]
                  ? `${p1Display} wins the round!`
                  : roundMatches[1] > roundMatches[0]
                  ? `${p2Display} wins the round!`
                  : `It's a tie!`
                : `Round ${levelIdx + 1} complete!`}
            </p>
            <p className="text-sm text-white/80 tabular-nums sm:text-base">
              {mode === 2
                ? `${p1Display} ${roundMatches[0]} – ${roundMatches[1]} ${p2Display} · Round wins ${roundWins[0]}–${roundWins[1]}`
                : `${moves} moves${new4x3Best ? ' · New 4×3 best!' : ''}`}
            </p>
            <p className="text-xs text-white/55">
              Next: {MEMORY_LEVELS[levelIdx + 1].cols}×{MEMORY_LEVELS[levelIdx + 1].rows} grid
            </p>
          </div>

          <div className="flex w-full max-w-[360px] items-center justify-center gap-3">
            <button
              type="button"
              tabIndex={-1}
              onClick={() => startLevel(levelIdx + 1)}
              className={`min-h-[52px] flex-1 rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none ${
                roundFocus === 0
                  ? 'scale-[1.03] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/70'
                  : 'border-white/20 bg-white/8 text-white/85'
              }`}
            >
              Next Level
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={exitGame}
              className={`min-h-[52px] flex-1 rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none ${
                roundFocus === 1
                  ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/70'
                  : 'border-white/20 bg-white/8 text-white/80'
              }`}
            >
              Exit
            </button>
          </div>
        </div>
      ) : phase === 'GAME_COMPLETE' ? (
        <div className="relative flex flex-col items-center gap-5 overflow-hidden rounded-2xl border border-amber-300/45 bg-amber-500/12 px-6 py-10 text-center">
          <div
            key={`win-sparks-${sparkKey}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            {SPARK_CLASSES.map((cls, i) => (
              <span key={i} className={`absolute h-3.5 w-3.5 rounded-full ${cls}`} />
            ))}
          </div>

          <div className="flex flex-col items-center gap-2">
            <p className="animate-maketen-pop font-display text-3xl font-semibold tracking-tight text-amber-200 sm:text-4xl">
              Congratulations!
            </p>
            <p className="text-base text-white sm:text-lg">
              You completed Memory Match!
            </p>
            <p className="text-sm text-white/80 tabular-nums sm:text-base">
              {completedAllMsg}
            </p>
            {mode === 2 && (
              <p className="text-xs text-white/60 tabular-nums sm:text-sm">
                Total matches: {p1Display} {totalMatches[0]} – {totalMatches[1]} {p2Display} · {totalMoves} moves
              </p>
            )}
          </div>

          <div className="flex w-full max-w-[360px] items-center justify-center gap-3">
            <button
              type="button"
              tabIndex={-1}
              onClick={returnToStart}
              className={`min-h-[52px] flex-1 rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none ${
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
              className={`min-h-[52px] flex-1 rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none ${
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
        <div className="flex flex-col gap-3">
          {/* Turn bar (2P) or gentle status bar (1P) */}
          <div className="flex min-h-[28px] flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            {mode === 2 ? (
              <div className="flex items-center gap-4 tabular-nums">
                <span
                  className={`font-medium ${
                    currentPlayer === 0 ? 'text-sky-300 underline decoration-2 underline-offset-4' : 'text-white/55'
                  }`}
                >
                  {p1Display}: {roundMatches[0]}
                </span>
                <span
                  className={`font-medium ${
                    currentPlayer === 1 ? 'text-amber-300 underline decoration-2 underline-offset-4' : 'text-white/55'
                  }`}
                >
                  {p2Display}: {roundMatches[1]}
                </span>
              </div>
            ) : (
              <span className="text-white/55 tabular-nums">
                {currentLevel.cols}×{currentLevel.rows} grid
              </span>
            )}

            <span
              className={`font-medium ${
                statusNote
                  ? 'text-emerald-200'
                  : mode === 2
                  ? currentPlayer === 0
                    ? 'text-sky-200'
                    : 'text-amber-200'
                  : 'text-white/45'
              }`}
            >
              {statusNote ??
                (mode === 2
                  ? `${currentPlayer === 0 ? p1Display : p2Display}'s turn`
                  : 'D-pad move · OK flip')}
            </span>
          </div>

          {/* Responsive Card Grid */}
          <div className={`grid ${currentLevel.gridClass} gap-2 sm:gap-2.5`}>
            {cards.map((card, idx) => {
              const isMatched = matchedSet.has(idx);
              const isFlipped = flippedSet.has(idx);
              const isFaceUp = isMatched || isFlipped;
              const isFocused = !playExitFocused && cardFocus === idx;
              const justMatched = isMatched && lastMatchSet.has(idx);

              return (
                <button
                  key={`${levelIdx}-${card.uid}`}
                  type="button"
                  tabIndex={-1}
                  aria-label={isFaceUp ? card.label : `Card ${idx + 1}, face down`}
                  onClick={() => {
                    playExitFocusedRef.current = false;
                    setPlayExitFocused(false);
                    cardFocusRef.current = idx;
                    setCardFocus(idx);
                    flipCard(idx);
                  }}
                  className={`relative flex ${currentLevel.cardHeightClass} w-full items-center justify-center rounded-xl border-2 transition-transform focus:outline-none sm:rounded-2xl ${
                    isFaceUp
                      ? `${card.bgClass} ${card.borderClass}`
                      : 'border-white/18 bg-white/[0.08]'
                  } ${
                    isMatched ? 'opacity-90' : ''
                  } ${
                    isFocused
                      ? 'z-10 scale-[1.04] border-sky-300 ring-2 ring-sky-300/80'
                      : ''
                  } ${justMatched ? 'animate-maketen-pop' : ''}`}
                >
                  {isFaceUp ? (
                    <MemoryCardIcon id={card.iconId} className="h-[74%] w-[74%]" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="font-display text-xl font-semibold text-white/35 sm:text-2xl"
                    >
                      ?
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Footer with navigable Exit button */}
          <div className="flex items-center justify-between gap-4 pt-1 text-xs text-white/55 sm:text-sm">
            <span>
              {playExitFocused
                ? 'OK to Exit · Up back to cards'
                : 'D-pad move · OK flip · Down to Exit'}
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={exitGame}
              className={`inline-flex min-h-[44px] min-w-[104px] items-center justify-center rounded-xl border px-4 text-xs font-medium transition-colors sm:text-sm ${
                playExitFocused
                  ? 'border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/75'
                  : 'border-white/18 bg-white/8 text-white/80 hover:bg-white/12 hover:text-white'
              }`}
            >
              Exit
            </button>
          </div>
        </div>
      )}
      {isPaused && (
        <ArcadePauseOverlay
          title="Memory Match"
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

MemoryMatchOverlay.displayName = 'MemoryMatchOverlay';
