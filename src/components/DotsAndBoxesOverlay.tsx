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
  recordArcadePlayerWin,
  sanitizePlayerName,
} from '../utils/arcadeScores';
import {
  claimEdge,
  clampGridSize,
  computeMaxGridSize,
  createDotsBoard,
  DEFAULT_GRID_SIZE,
  DotsAndBoxesState,
  DotsDirection,
  DotsPlayerId,
  EdgeRef,
  findNearestOpenEdge,
  isEdgeClaimed,
  isSameEdge,
  MIN_GRID_SIZE,
  moveEdgeFocus,
} from '../utils/dotsAndBoxes';
import {
  activateTextInputEdit,
  armTextInputBorderOnly,
  isActivelyEditingTextElement,
  shouldUseReadOnlyNavigationGuard,
  unlockTextInputOnPointerDown,
} from '../utils/tvTextInput';
import { ArcadePauseOverlay, PauseMenuOption } from './ArcadePauseOverlay';

export type DotsAndBoxesDirection = DotsDirection;

export interface DotsAndBoxesHandle {
  handleDirection: (dir: DotsAndBoxesDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface DotsAndBoxesOverlayProps {
  onBackToArcade: () => void;
  onScoreSaved?: (record: ArcadeGameRecord) => void;
}

type GamePhase = 'SETUP' | 'PLAYING' | 'FINISHED';
type FooterFocus = 'pause' | 'exit' | null;

type SetupFocus =
  | { kind: 'p1-input' }
  | { kind: 'p1-quick'; index: number }
  | { kind: 'p2-input' }
  | { kind: 'p2-quick'; index: number }
  | { kind: 'size'; value: number }
  | { kind: 'start' }
  | { kind: 'exit' };

type EndFocus = 'again' | 'setup' | 'exit';

const PAUSE_OPTIONS: readonly PauseMenuOption[] = [
  { id: 'continue', label: 'Continue' },
  { id: 'restart', label: 'Restart Match' },
  { id: 'exit', label: 'Exit' },
];

const PLAYER_COLORS: readonly [string, string] = ['#38BDF8', '#FB7185'];
const PLAYER_BG_CLASSES: readonly [string, string] = [
  'bg-sky-400',
  'bg-rose-400',
];
const PLAYER_TEXT_CLASSES: readonly [string, string] = [
  'text-sky-300',
  'text-rose-300',
];
const PLAYER_BORDER_ACTIVE: readonly [string, string] = [
  'border-sky-300/80 bg-sky-500/15',
  'border-rose-300/80 bg-rose-500/15',
];

const SVG_CELL = 60;
const SVG_PAD = 24;

function computeViewportMaxGrid(): number {
  if (typeof window === 'undefined') return DEFAULT_GRID_SIZE;
  const availH = Math.max(220, window.innerHeight - 210);
  const availW = Math.max(220, Math.min(window.innerWidth - 56, 840));
  return computeMaxGridSize(availW, availH);
}

function getInitialPlayerNames(names: string[]): [string, string] {
  const p1 = names[0] ? sanitizePlayerName(names[0]) : 'Player 1';
  const distinctSecond = names.find(
    (n) => sanitizePlayerName(n).toLowerCase() !== p1.toLowerCase()
  );
  const p2 = distinctSecond ? sanitizePlayerName(distinctSecond) : 'Player 2';
  return [p1 || 'Player 1', p2 || 'Player 2'];
}

export const DotsAndBoxesOverlay = forwardRef<
  DotsAndBoxesHandle,
  DotsAndBoxesOverlayProps
>(({ onBackToArcade, onScoreSaved }, ref) => {
  const p1InputRef = useRef<HTMLInputElement | null>(null);
  const p2InputRef = useRef<HTMLInputElement | null>(null);

  const initialNamesRef = useRef<string[] | null>(null);
  if (initialNamesRef.current === null) {
    initialNamesRef.current = getArcadeRecentNames();
  }
  const [defaultP1, defaultP2] = getInitialPlayerNames(initialNamesRef.current);

  const [maxGridSize, setMaxGridSize] = useState<number>(() =>
    computeViewportMaxGrid()
  );
  const [selectedSize, setSelectedSize] = useState<number>(() =>
    clampGridSize(DEFAULT_GRID_SIZE, computeViewportMaxGrid())
  );
  const [recentNames, setRecentNames] = useState<string[]>(
    () => initialNamesRef.current ?? []
  );
  const [record, setRecord] = useState<ArcadeGameRecord>(() =>
    getArcadeGameRecord('dots_and_boxes')
  );
  const [p1Name, setP1Name] = useState<string>(defaultP1);
  const [p2Name, setP2Name] = useState<string>(defaultP2);
  const [phase, setPhase] = useState<GamePhase>('SETUP');
  const [setupFocus, setSetupFocus] = useState<SetupFocus>({ kind: 'start' });
  const [board, setBoard] = useState<DotsAndBoxesState>(() =>
    createDotsBoard(DEFAULT_GRID_SIZE)
  );
  const [focusedEdge, setFocusedEdge] = useState<EdgeRef>({
    orientation: 'h',
    row: 0,
    col: 0,
  });
  const [footerFocus, setFooterFocus] = useState<FooterFocus>(null);
  const [endFocus, setEndFocus] = useState<EndFocus>('again');
  const [statusCue, setStatusCue] = useState<string | null>(null);
  const [winnerWins, setWinnerWins] = useState<number | null>(null);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [pauseFocus, setPauseFocus] = useState<number>(0);

  // Refs for synchronous TV-remote handler access
  const phaseRef = useRef<GamePhase>(phase);
  phaseRef.current = phase;
  const maxGridRef = useRef<number>(maxGridSize);
  maxGridRef.current = maxGridSize;
  const selectedSizeRef = useRef<number>(selectedSize);
  selectedSizeRef.current = selectedSize;
  const recentNamesRef = useRef<string[]>(recentNames);
  recentNamesRef.current = recentNames;
  const p1NameRef = useRef<string>(p1Name);
  p1NameRef.current = p1Name;
  const p2NameRef = useRef<string>(p2Name);
  p2NameRef.current = p2Name;
  const setupFocusRef = useRef<SetupFocus>(setupFocus);
  setupFocusRef.current = setupFocus;
  const boardRef = useRef<DotsAndBoxesState>(board);
  boardRef.current = board;
  const focusedEdgeRef = useRef<EdgeRef>(focusedEdge);
  focusedEdgeRef.current = focusedEdge;
  const footerFocusRef = useRef<FooterFocus>(footerFocus);
  footerFocusRef.current = footerFocus;
  const endFocusRef = useRef<EndFocus>(endFocus);
  endFocusRef.current = endFocus;
  const isPausedRef = useRef<boolean>(isPaused);
  isPausedRef.current = isPaused;
  const pauseFocusRef = useRef<number>(pauseFocus);
  pauseFocusRef.current = pauseFocus;
  const winnerCommittedRef = useRef<boolean>(false);

  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;
  const onScoreSavedRef = useRef(onScoreSaved);
  onScoreSavedRef.current = onScoreSaved;

  const blurAllInputs = useCallback(() => {
    for (const el of [p1InputRef.current, p2InputRef.current]) {
      if (!el) continue;
      armTextInputBorderOnly(el);
      if (document.activeElement === el) {
        el.blur();
      }
    }
  }, []);

  const exitGame = useCallback(() => {
    isPausedRef.current = false;
    setIsPaused(false);
    blurAllInputs();
    onBackToArcadeRef.current();
  }, [blurAllInputs]);

  const openPause = useCallback(() => {
    if (phaseRef.current !== 'PLAYING') return;
    pauseFocusRef.current = 0;
    setPauseFocus(0);
    isPausedRef.current = true;
    setIsPaused(true);
  }, []);

  const closePause = useCallback(() => {
    if (!isPausedRef.current) return;
    isPausedRef.current = false;
    setIsPaused(false);
  }, []);

  const startMatch = useCallback(
    (overrideSize?: number) => {
      blurAllInputs();
      const cleanP1 = sanitizePlayerName(p1NameRef.current) || 'Player 1';
      const cleanP2 = sanitizePlayerName(p2NameRef.current) || 'Player 2';
      p1NameRef.current = cleanP1;
      p2NameRef.current = cleanP2;
      setP1Name(cleanP1);
      setP2Name(cleanP2);

      const size = clampGridSize(
        overrideSize ?? selectedSizeRef.current,
        maxGridRef.current
      );
      selectedSizeRef.current = size;
      setSelectedSize(size);

      const nextBoard = createDotsBoard(size);
      const startEdge: EdgeRef = { orientation: 'h', row: 0, col: 0 };
      boardRef.current = nextBoard;
      focusedEdgeRef.current = startEdge;
      footerFocusRef.current = null;
      winnerCommittedRef.current = false;
      isPausedRef.current = false;
      phaseRef.current = 'PLAYING';

      setBoard(nextBoard);
      setFocusedEdge(startEdge);
      setFooterFocus(null);
      setStatusCue(`${cleanP1} starts`);
      setWinnerWins(null);
      setIsPaused(false);
      setPhase('PLAYING');
    },
    [blurAllInputs]
  );

  const openSetup = useCallback(() => {
    isPausedRef.current = false;
    setIsPaused(false);
    const refreshedNames = getArcadeRecentNames();
    recentNamesRef.current = refreshedNames;
    setRecentNames(refreshedNames);
    setRecord(getArcadeGameRecord('dots_and_boxes'));
    const nextFocus: SetupFocus = { kind: 'start' };
    setupFocusRef.current = nextFocus;
    setSetupFocus(nextFocus);
    phaseRef.current = 'SETUP';
    setPhase('SETUP');
  }, []);

  const handlePauseSelect = useCallback(
    (id: PauseMenuOption['id']) => {
      if (id === 'continue') {
        closePause();
      } else if (id === 'restart') {
        startMatch(boardRef.current.size);
      } else if (id === 'exit') {
        exitGame();
      }
    },
    [closePause, startMatch, exitGame]
  );

  const getPlayerLabel = useCallback((id: DotsPlayerId): string => {
    return id === 0
      ? sanitizePlayerName(p1NameRef.current) || 'Player 1'
      : sanitizePlayerName(p2NameRef.current) || 'Player 2';
  }, []);

  const attemptClaimEdge = useCallback(
    (edge: EdgeRef) => {
      if (phaseRef.current !== 'PLAYING' || isPausedRef.current) return;
      const result = claimEdge(boardRef.current, edge);
      if (!result.claimed) return;

      const nextBoard = result.state;
      const actor = boardRef.current.currentPlayer;
      const actorName = getPlayerLabel(actor);
      boardRef.current = nextBoard;
      setBoard(nextBoard);

      if (nextBoard.isFinished) {
        const [s0, s1] = nextBoard.scores;
        if (!winnerCommittedRef.current && s0 !== s1) {
          winnerCommittedRef.current = true;
          const winnerId: DotsPlayerId = s0 > s1 ? 0 : 1;
          const winnerName = getPlayerLabel(winnerId);
          const saved = recordArcadePlayerWin('dots_and_boxes', winnerName);
          setRecord(saved.record);
          setRecentNames(saved.recentNames);
          recentNamesRef.current = saved.recentNames;
          setWinnerWins(saved.playerWins);
          onScoreSavedRef.current?.(saved.record);
        } else if (s0 === s1) {
          setWinnerWins(null);
        }
        endFocusRef.current = 'again';
        setEndFocus('again');
        phaseRef.current = 'FINISHED';
        setPhase('FINISHED');
        setStatusCue(null);
        return;
      }

      if (result.scored > 0) {
        setStatusCue(
          result.scored === 2
            ? `${actorName} took 2 boxes · Go again!`
            : `${actorName} took a box · Go again!`
        );
      } else {
        const nextName = getPlayerLabel(nextBoard.currentPlayer);
        setStatusCue(`${nextName}'s turn`);
      }

      // Advance focus smoothly to the nearest open line so remote players can chain easily
      const nearest = findNearestOpenEdge(nextBoard, edge);
      if (nearest) {
        focusedEdgeRef.current = nearest;
        setFocusedEdge(nearest);
      }
      footerFocusRef.current = null;
      setFooterFocus(null);
    },
    [getPlayerLabel]
  );

  // Dynamic viewport sizing so max offered grid size always fits comfortably on screen
  useEffect(() => {
    const handleResize = () => {
      const nextMax = computeViewportMaxGrid();
      maxGridRef.current = nextMax;
      setMaxGridSize(nextMax);
      if (phaseRef.current === 'SETUP' && selectedSizeRef.current > nextMax) {
        selectedSizeRef.current = nextMax;
        setSelectedSize(nextMax);
        if (
          setupFocusRef.current.kind === 'size' &&
          setupFocusRef.current.value > nextMax
        ) {
          const clamped: SetupFocus = { kind: 'size', value: nextMax };
          setupFocusRef.current = clamped;
          setSetupFocus(clamped);
        }
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Native TV modal guard + background auto-pause (zero idle timers/rAF loops)
  useEffect(() => {
    try {
      window.AmbientHomeGuard?.setGameModalActive?.(true);
    } catch {
      // Ignore native bridge call errors
    }
    const suspendForBackground = () => {
      if (phaseRef.current === 'PLAYING') {
        openPause();
      }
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
      p1InputRef.current = null;
      p2InputRef.current = null;
      initialNamesRef.current = null;
      recentNamesRef.current = [];
    };
  }, [openPause]);

  // Keep DOM focus visually synced with TV navigation on setup text inputs
  useEffect(() => {
    if (phase !== 'SETUP') return;
    const p1El = p1InputRef.current;
    const p2El = p2InputRef.current;
    if (setupFocus.kind === 'p1-input') {
      if (p1El && document.activeElement !== p1El) {
        armTextInputBorderOnly(p1El);
        p1El.focus({ preventScroll: true });
      }
    } else if (p1El && document.activeElement === p1El) {
      armTextInputBorderOnly(p1El);
      p1El.blur();
    }

    if (setupFocus.kind === 'p2-input') {
      if (p2El && document.activeElement !== p2El) {
        armTextInputBorderOnly(p2El);
        p2El.focus({ preventScroll: true });
      }
    } else if (p2El && document.activeElement === p2El) {
      armTextInputBorderOnly(p2El);
      p2El.blur();
    }
  }, [phase, setupFocus]);

  const setSetupFocusSync = useCallback((next: SetupFocus) => {
    setupFocusRef.current = next;
    setSetupFocus(next);
  }, []);

  const handleDirection = useCallback(
    (dir: DotsAndBoxesDirection) => {
      if (isPausedRef.current) {
        if (dir === 'up' || dir === 'left') {
          const next =
            (pauseFocusRef.current - 1 + PAUSE_OPTIONS.length) %
            PAUSE_OPTIONS.length;
          pauseFocusRef.current = next;
          setPauseFocus(next);
        } else if (dir === 'down' || dir === 'right') {
          const next = (pauseFocusRef.current + 1) % PAUSE_OPTIONS.length;
          pauseFocusRef.current = next;
          setPauseFocus(next);
        }
        return;
      }

      const curPhase = phaseRef.current;

      if (curPhase === 'SETUP') {
        const names = recentNamesRef.current;
        const maxSize = maxGridRef.current;
        const cur = setupFocusRef.current;

        if (cur.kind === 'p1-input') {
          if (dir === 'right' && names.length > 0) {
            setSetupFocusSync({ kind: 'p1-quick', index: 0 });
          } else if (dir === 'down') {
            setSetupFocusSync({ kind: 'p2-input' });
          }
          return;
        }
        if (cur.kind === 'p1-quick') {
          if (dir === 'left') {
            setSetupFocusSync(
              cur.index > 0
                ? { kind: 'p1-quick', index: cur.index - 1 }
                : { kind: 'p1-input' }
            );
          } else if (dir === 'right' && cur.index < names.length - 1) {
            setSetupFocusSync({ kind: 'p1-quick', index: cur.index + 1 });
          } else if (dir === 'down') {
            setSetupFocusSync({
              kind: 'p2-quick',
              index: Math.min(cur.index, names.length - 1),
            });
          }
          return;
        }
        if (cur.kind === 'p2-input') {
          if (dir === 'up') {
            setSetupFocusSync({ kind: 'p1-input' });
          } else if (dir === 'right' && names.length > 0) {
            setSetupFocusSync({ kind: 'p2-quick', index: 0 });
          } else if (dir === 'down') {
            setSetupFocusSync({ kind: 'size', value: selectedSizeRef.current });
          }
          return;
        }
        if (cur.kind === 'p2-quick') {
          if (dir === 'up') {
            setSetupFocusSync({
              kind: 'p1-quick',
              index: Math.min(cur.index, names.length - 1),
            });
          } else if (dir === 'left') {
            setSetupFocusSync(
              cur.index > 0
                ? { kind: 'p2-quick', index: cur.index - 1 }
                : { kind: 'p2-input' }
            );
          } else if (dir === 'right' && cur.index < names.length - 1) {
            setSetupFocusSync({ kind: 'p2-quick', index: cur.index + 1 });
          } else if (dir === 'down') {
            setSetupFocusSync({ kind: 'size', value: selectedSizeRef.current });
          }
          return;
        }
        if (cur.kind === 'size') {
          if (dir === 'left' && cur.value > MIN_GRID_SIZE) {
            setSetupFocusSync({ kind: 'size', value: cur.value - 1 });
          } else if (dir === 'right' && cur.value < maxSize) {
            setSetupFocusSync({ kind: 'size', value: cur.value + 1 });
          } else if (dir === 'up') {
            setSetupFocusSync({ kind: 'p2-input' });
          } else if (dir === 'down') {
            setSetupFocusSync({ kind: 'start' });
          }
          return;
        }
        if (cur.kind === 'start') {
          if (dir === 'up') {
            setSetupFocusSync({ kind: 'size', value: selectedSizeRef.current });
          } else if (dir === 'right') {
            setSetupFocusSync({ kind: 'exit' });
          }
          return;
        }
        // exit
        if (dir === 'up') {
          setSetupFocusSync({ kind: 'size', value: selectedSizeRef.current });
        } else if (dir === 'left') {
          setSetupFocusSync({ kind: 'start' });
        }
        return;
      }

      if (curPhase === 'FINISHED') {
        const order: EndFocus[] = ['again', 'setup', 'exit'];
        const idx = order.indexOf(endFocusRef.current);
        if (dir === 'left' || dir === 'up') {
          const next = order[Math.max(0, idx - 1)];
          endFocusRef.current = next;
          setEndFocus(next);
        } else if (dir === 'right' || dir === 'down') {
          const next = order[Math.min(order.length - 1, idx + 1)];
          endFocusRef.current = next;
          setEndFocus(next);
        }
        return;
      }

      // PLAYING phase
      const size = boardRef.current.size;
      const curFooter = footerFocusRef.current;

      if (curFooter === 'pause') {
        if (dir === 'right') {
          footerFocusRef.current = 'exit';
          setFooterFocus('exit');
        } else if (dir === 'up') {
          const backEdge: EdgeRef = {
            orientation: 'h',
            row: size,
            col: Math.floor((size - 1) / 2),
          };
          footerFocusRef.current = null;
          focusedEdgeRef.current = backEdge;
          setFooterFocus(null);
          setFocusedEdge(backEdge);
        }
        return;
      }
      if (curFooter === 'exit') {
        if (dir === 'left') {
          footerFocusRef.current = 'pause';
          setFooterFocus('pause');
        } else if (dir === 'up') {
          const backEdge: EdgeRef = {
            orientation: 'h',
            row: size,
            col: Math.min(size - 1, Math.ceil((size - 1) / 2)),
          };
          footerFocusRef.current = null;
          focusedEdgeRef.current = backEdge;
          setFooterFocus(null);
          setFocusedEdge(backEdge);
        }
        return;
      }

      const nextEdge = moveEdgeFocus(focusedEdgeRef.current, dir, size);
      if (nextEdge === null) {
        footerFocusRef.current = 'pause';
        setFooterFocus('pause');
      } else {
        focusedEdgeRef.current = nextEdge;
        setFocusedEdge(nextEdge);
      }
    },
    [setSetupFocusSync]
  );

  const handleConfirm = useCallback(() => {
    if (isPausedRef.current) {
      const option = PAUSE_OPTIONS[pauseFocusRef.current];
      if (option) handlePauseSelect(option.id);
      return;
    }

    const curPhase = phaseRef.current;

    if (curPhase === 'SETUP') {
      const cur = setupFocusRef.current;
      if (cur.kind === 'p1-input') {
        if (p1InputRef.current) activateTextInputEdit(p1InputRef.current);
      } else if (cur.kind === 'p1-quick') {
        const chosen = recentNamesRef.current[cur.index];
        if (chosen) {
          p1NameRef.current = chosen;
          setP1Name(chosen);
        }
      } else if (cur.kind === 'p2-input') {
        if (p2InputRef.current) activateTextInputEdit(p2InputRef.current);
      } else if (cur.kind === 'p2-quick') {
        const chosen = recentNamesRef.current[cur.index];
        if (chosen) {
          p2NameRef.current = chosen;
          setP2Name(chosen);
        }
      } else if (cur.kind === 'size') {
        selectedSizeRef.current = cur.value;
        setSelectedSize(cur.value);
      } else if (cur.kind === 'start') {
        startMatch();
      } else if (cur.kind === 'exit') {
        exitGame();
      }
      return;
    }

    if (curPhase === 'FINISHED') {
      if (endFocusRef.current === 'again') {
        startMatch(boardRef.current.size);
      } else if (endFocusRef.current === 'setup') {
        openSetup();
      } else {
        exitGame();
      }
      return;
    }

    // PLAYING phase
    if (footerFocusRef.current === 'pause') {
      openPause();
      return;
    }
    if (footerFocusRef.current === 'exit') {
      exitGame();
      return;
    }
    attemptClaimEdge(focusedEdgeRef.current);
  }, [
    handlePauseSelect,
    startMatch,
    openSetup,
    openPause,
    exitGame,
    attemptClaimEdge,
  ]);

  const handleBack = useCallback(() => {
    for (const el of [p1InputRef.current, p2InputRef.current]) {
      if (el && isActivelyEditingTextElement(el)) {
        armTextInputBorderOnly(el);
        el.blur();
        return;
      }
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
    for (const el of [p1InputRef.current, p2InputRef.current]) {
      if (el && isActivelyEditingTextElement(el)) {
        armTextInputBorderOnly(el);
        el.blur();
        return true;
      }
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

  const gridSizes: number[] = [];
  for (let n = MIN_GRID_SIZE; n <= maxGridSize; n++) {
    gridSizes.push(n);
  }

  const displayP1 = sanitizePlayerName(p1Name) || 'Player 1';
  const displayP2 = sanitizePlayerName(p2Name) || 'Player 2';
  const totalBoxes = board.size * board.size;
  const remainingBoxes = Math.max(0, totalBoxes - (board.scores[0] + board.scores[1]));
  const activeColor = PLAYER_COLORS[board.currentPlayer];
  const viewSize = board.size * SVG_CELL + SVG_PAD * 2;
  const hitWidth = Math.max(24, Math.min(34, SVG_CELL * 0.54));

  const isDotHighlighted = (r: number, c: number): boolean => {
    if (phase !== 'PLAYING' || footerFocus !== null) return false;
    const f = focusedEdge;
    if (f.orientation === 'h') {
      return r === f.row && (c === f.col || c === f.col + 1);
    }
    return c === f.col && (r === f.row || r === f.row + 1);
  };

  const isDraw = board.scores[0] === board.scores[1];
  const winnerId: DotsPlayerId = board.scores[0] > board.scores[1] ? 0 : 1;
  const winnerName = winnerId === 0 ? displayP1 : displayP2;

  return (
    <div className="tv-surface relative flex max-h-[94vh] w-full max-w-[900px] flex-col gap-3 overflow-hidden rounded-3xl border border-white/15 bg-[#0A0D13]/96 p-4 text-white shadow-2xl sm:p-5">
      {/* Compact Header */}
      {phase !== 'PLAYING' ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div>
            <h2 className="font-display text-xl font-light tracking-tight text-white sm:text-2xl">
              Dots and Boxes
            </h2>
          </div>
          <p className="text-xs text-white/55 tabular-nums sm:text-sm">
            {selectedSize}×{selectedSize} boxes · {selectedSize + 1}×
            {selectedSize + 1} dots
          </p>
        </div>
      ) : (
        <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
          {/* Player 1 Score Card */}
          <div
            className={`flex min-w-0 items-center justify-between gap-2 rounded-2xl border px-3 py-2 transition-colors ${
              board.currentPlayer === 0
                ? PLAYER_BORDER_ACTIVE[0]
                : 'border-white/10 bg-white/[0.03]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 rounded-md ${PLAYER_BG_CLASSES[0]}`}
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white sm:text-base">
                  {displayP1}
                </p>
                <p
                  className={`text-[11px] leading-tight whitespace-nowrap ${
                    board.currentPlayer === 0
                      ? PLAYER_TEXT_CLASSES[0]
                      : 'text-white/40'
                  }`}
                >
                  {board.currentPlayer === 0 ? 'Your turn' : 'Waiting'}
                </p>
              </div>
            </div>
            <span className="shrink-0 font-display text-2xl font-bold tabular-nums text-sky-300 sm:text-3xl">
              {board.scores[0]}
            </span>
          </div>

          {/* Center board meta */}
          <div className="px-1 text-center tabular-nums sm:px-2">
            <p className="text-xs font-medium text-white/80 whitespace-nowrap sm:text-sm">
              {remainingBoxes} left
            </p>
            <p className="text-[11px] text-white/45 whitespace-nowrap">
              {board.size}×{board.size}
            </p>
          </div>

          {/* Player 2 Score Card */}
          <div
            className={`flex min-w-0 items-center justify-between gap-2 rounded-2xl border px-3 py-2 transition-colors ${
              board.currentPlayer === 1
                ? PLAYER_BORDER_ACTIVE[1]
                : 'border-white/10 bg-white/[0.03]'
            }`}
          >
            <span className="shrink-0 font-display text-2xl font-bold tabular-nums text-rose-300 sm:text-3xl">
              {board.scores[1]}
            </span>
            <div className="flex min-w-0 items-center justify-end gap-2.5 text-right">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white sm:text-base">
                  {displayP2}
                </p>
                <p
                  className={`text-[11px] leading-tight whitespace-nowrap ${
                    board.currentPlayer === 1
                      ? PLAYER_TEXT_CLASSES[1]
                      : 'text-white/40'
                  }`}
                >
                  {board.currentPlayer === 1 ? 'Your turn' : 'Waiting'}
                </p>
              </div>
              <span
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 rounded-md ${PLAYER_BG_CLASSES[1]}`}
              />
            </div>
          </div>
        </div>
      )}

      {phase === 'SETUP' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:flex-row sm:items-stretch sm:gap-6 sm:p-6">
          <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
            <div className="flex flex-col gap-3.5">
              {/* Player 1 Picker */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 shrink-0 rounded-sm ${PLAYER_BG_CLASSES[0]}`}
                  />
                  <span className="text-xs font-medium tracking-wide text-white/75 uppercase">
                    Player 1 · Blue
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={p1InputRef}
                    type="text"
                    maxLength={MAX_PLAYER_NAME_LENGTH}
                    value={p1Name}
                    readOnly={shouldUseReadOnlyNavigationGuard()}
                    placeholder="Player 1"
                    aria-label="Player 1 name"
                    onPointerDown={(e) => unlockTextInputOnPointerDown(e.currentTarget)}
                    onFocus={() => setSetupFocusSync({ kind: 'p1-input' })}
                    onChange={(e) => {
                      p1NameRef.current = e.target.value;
                      setP1Name(e.target.value);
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
                        armTextInputBorderOnly(e.currentTarget);
                        e.currentTarget.blur();
                        setSetupFocusSync({ kind: 'p2-input' });
                      }
                    }}
                    className={`min-h-[44px] w-[150px] shrink-0 rounded-xl border bg-white/[0.07] px-3 text-sm text-white placeholder-white/40 focus:outline-none ${
                      setupFocus.kind === 'p1-input'
                        ? 'border-sky-300 ring-2 ring-sky-300/70'
                        : 'border-white/18'
                    }`}
                  />
                  {recentNames.map((name, idx) => {
                    const isFocused =
                      setupFocus.kind === 'p1-quick' && setupFocus.index === idx;
                    const isSelected =
                      sanitizePlayerName(p1Name).toLowerCase() ===
                      name.toLowerCase();
                    return (
                      <button
                        key={`p1-${name}`}
                        type="button"
                        tabIndex={-1}
                        onFocus={() =>
                          setSetupFocusSync({ kind: 'p1-quick', index: idx })
                        }
                        onClick={() => {
                          p1NameRef.current = name;
                          setP1Name(name);
                        }}
                        className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-xl border px-3 text-xs font-medium transition-colors sm:text-sm ${
                          isFocused
                            ? 'border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/70'
                            : isSelected
                            ? 'border-sky-300/60 bg-sky-500/15 text-sky-100'
                            : 'border-white/15 bg-white/[0.05] text-white/75 hover:bg-white/12'
                        }`}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Player 2 Picker */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 shrink-0 rounded-sm ${PLAYER_BG_CLASSES[1]}`}
                  />
                  <span className="text-xs font-medium tracking-wide text-white/75 uppercase">
                    Player 2 · Rose
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={p2InputRef}
                    type="text"
                    maxLength={MAX_PLAYER_NAME_LENGTH}
                    value={p2Name}
                    readOnly={shouldUseReadOnlyNavigationGuard()}
                    placeholder="Player 2"
                    aria-label="Player 2 name"
                    onPointerDown={(e) => unlockTextInputOnPointerDown(e.currentTarget)}
                    onFocus={() => setSetupFocusSync({ kind: 'p2-input' })}
                    onChange={(e) => {
                      p2NameRef.current = e.target.value;
                      setP2Name(e.target.value);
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
                        armTextInputBorderOnly(e.currentTarget);
                        e.currentTarget.blur();
                        setSetupFocusSync({
                          kind: 'size',
                          value: selectedSizeRef.current,
                        });
                      }
                    }}
                    className={`min-h-[44px] w-[150px] shrink-0 rounded-xl border bg-white/[0.07] px-3 text-sm text-white placeholder-white/40 focus:outline-none ${
                      setupFocus.kind === 'p2-input'
                        ? 'border-rose-300 ring-2 ring-rose-300/70'
                        : 'border-white/18'
                    }`}
                  />
                  {recentNames.map((name, idx) => {
                    const isFocused =
                      setupFocus.kind === 'p2-quick' && setupFocus.index === idx;
                    const isSelected =
                      sanitizePlayerName(p2Name).toLowerCase() ===
                      name.toLowerCase();
                    return (
                      <button
                        key={`p2-${name}`}
                        type="button"
                        tabIndex={-1}
                        onFocus={() =>
                          setSetupFocusSync({ kind: 'p2-quick', index: idx })
                        }
                        onClick={() => {
                          p2NameRef.current = name;
                          setP2Name(name);
                        }}
                        className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-xl border px-3 text-xs font-medium transition-colors sm:text-sm ${
                          isFocused
                            ? 'border-rose-300 bg-rose-400/25 text-white ring-2 ring-rose-300/70'
                            : isSelected
                            ? 'border-rose-300/60 bg-rose-500/15 text-rose-100'
                            : 'border-white/15 bg-white/[0.05] text-white/75 hover:bg-white/12'
                        }`}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Grid Size Selector (Boxes) */}
              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium tracking-wide text-white/75 uppercase">
                    Grid Size
                  </span>
                  <span className="text-xs text-white/50 tabular-nums">
                    {selectedSize * selectedSize} boxes · {selectedSize + 1}×
                    {selectedSize + 1} dots
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {gridSizes.map((size) => {
                    const isSelected = selectedSize === size;
                    const isFocused =
                      setupFocus.kind === 'size' && setupFocus.value === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        tabIndex={-1}
                        onFocus={() =>
                          setSetupFocusSync({ kind: 'size', value: size })
                        }
                        onClick={() => {
                          selectedSizeRef.current = size;
                          setSelectedSize(size);
                        }}
                        className={`min-h-[44px] min-w-[54px] shrink-0 whitespace-nowrap rounded-xl border px-2.5 text-sm font-semibold tabular-nums transition-transform focus:outline-none ${
                          isFocused
                            ? 'scale-[1.04] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/75'
                            : isSelected
                            ? 'border-amber-300/70 bg-amber-400/15 text-amber-100'
                            : 'border-white/15 bg-white/[0.05] text-white/75 hover:bg-white/12'
                        }`}
                      >
                        {size}×{size}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => setSetupFocusSync({ kind: 'start' })}
                onClick={() => startMatch()}
                className={`min-h-[50px] min-w-[140px] flex-1 whitespace-nowrap rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none sm:max-w-[190px] sm:text-lg ${
                  setupFocus.kind === 'start'
                    ? 'scale-[1.03] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/75'
                    : 'border-white/20 bg-white/10 text-white/85'
                }`}
              >
                Start
              </button>
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => setSetupFocusSync({ kind: 'exit' })}
                onClick={exitGame}
                className={`min-h-[50px] min-w-[110px] whitespace-nowrap rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none sm:text-lg ${
                  setupFocus.kind === 'exit'
                    ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/75'
                    : 'border-white/20 bg-white/[0.06] text-white/80'
                }`}
              >
                Exit
              </button>
            </div>
          </div>

          {/* Wins Leaderboard */}
          <div className="flex min-h-0 max-h-[280px] w-full flex-col border-t border-white/12 pt-4 sm:max-h-none sm:w-[220px] sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-xs font-medium tracking-wide text-white/75 uppercase">
                Wins
              </span>
              <span className="text-xs text-white/45 tabular-nums">
                Top {record.leaderboard.length}
              </span>
            </div>

            {record.leaderboard.length === 0 ? (
              <p className="py-4 text-xs text-white/45 sm:text-sm">
                No wins saved yet.
              </p>
            ) : (
              <ol className="no-scrollbar flex-1 divide-y divide-white/8 overflow-y-auto pr-1">
                {record.leaderboard.map((entry, idx) => (
                  <li
                    key={`${entry.name}-${idx}`}
                    className="flex items-center justify-between gap-3 py-1.5 text-xs tabular-nums sm:text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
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
      ) : phase === 'FINISHED' ? (
        <div className="flex flex-col items-center gap-5 rounded-2xl border border-white/15 bg-white/[0.04] px-6 py-8 text-center">
          <div className="flex flex-col items-center gap-2">
            {isDraw ? (
              <>
                <p className="font-display text-3xl font-semibold tracking-tight text-amber-200 sm:text-4xl">
                  It&apos;s a Draw!
                </p>
                <p className="text-sm text-white/70 sm:text-base">
                  Equal boxes claimed — no win added
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`h-5 w-5 rounded-md ${PLAYER_BG_CLASSES[winnerId]}`}
                  />
                  <p className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                    {winnerName} wins!
                  </p>
                </div>
                {winnerWins !== null && (
                  <p className="text-sm text-amber-200/90 tabular-nums sm:text-base">
                    {winnerName} now has {winnerWins}{' '}
                    {winnerWins === 1 ? 'win' : 'wins'}
                  </p>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-6 rounded-2xl border border-white/10 bg-[#0E131D] px-6 py-3 tabular-nums">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className={`h-3.5 w-3.5 rounded-sm ${PLAYER_BG_CLASSES[0]}`}
              />
              <span className="max-w-[140px] truncate text-sm text-white/80 sm:text-base">
                {displayP1}
              </span>
              <span className="font-display text-2xl font-bold text-sky-300">
                {board.scores[0]}
              </span>
            </div>
            <span className="text-white/30">–</span>
            <div className="flex items-center gap-2.5">
              <span className="font-display text-2xl font-bold text-rose-300">
                {board.scores[1]}
              </span>
              <span className="max-w-[140px] truncate text-sm text-white/80 sm:text-base">
                {displayP2}
              </span>
              <span
                aria-hidden="true"
                className={`h-3.5 w-3.5 rounded-sm ${PLAYER_BG_CLASSES[1]}`}
              />
            </div>
          </div>

          <div className="flex w-full max-w-[440px] flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              tabIndex={-1}
              onFocus={() => {
                endFocusRef.current = 'again';
                setEndFocus('again');
              }}
              onClick={() => startMatch(board.size)}
              className={`min-h-[50px] flex-1 whitespace-nowrap rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none ${
                endFocus === 'again'
                  ? 'scale-[1.03] border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/75'
                  : 'border-white/20 bg-white/10 text-white/85'
              }`}
            >
              Play Again
            </button>
            <button
              type="button"
              tabIndex={-1}
              onFocus={() => {
                endFocusRef.current = 'setup';
                setEndFocus('setup');
              }}
              onClick={openSetup}
              className={`min-h-[50px] flex-1 whitespace-nowrap rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none ${
                endFocus === 'setup'
                  ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/75'
                  : 'border-white/20 bg-white/[0.06] text-white/85'
              }`}
            >
              Setup
            </button>
            <button
              type="button"
              tabIndex={-1}
              onFocus={() => {
                endFocusRef.current = 'exit';
                setEndFocus('exit');
              }}
              onClick={exitGame}
              className={`min-h-[50px] min-w-[100px] whitespace-nowrap rounded-2xl border px-5 text-base font-medium transition-transform focus:outline-none ${
                endFocus === 'exit'
                  ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/75'
                  : 'border-white/20 bg-white/[0.06] text-white/80'
              }`}
            >
              Exit
            </button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center gap-2.5">
          {/* Responsive Square Drafting Board */}
          <div className="flex min-h-0 w-full flex-1 items-center justify-center rounded-2xl border border-white/10 bg-[#0E131D] p-2 sm:p-3">
            <svg
              viewBox={`0 0 ${viewSize} ${viewSize}`}
              role="application"
              aria-label={`Dots and Boxes board, ${board.size} by ${board.size} boxes`}
              className="block aspect-square h-full max-h-[68vh] w-auto max-w-full select-none"
            >
              {/* Layer 1: Completed boxes filled with the player's colour */}
              {board.boxes.map((rowArr, r) =>
                rowArr.map((owner, c) => {
                  if (owner === null) return null;
                  const inset = 5;
                  return (
                    <rect
                      key={`box-${r}-${c}`}
                      x={SVG_PAD + c * SVG_CELL + inset}
                      y={SVG_PAD + r * SVG_CELL + inset}
                      width={SVG_CELL - inset * 2}
                      height={SVG_CELL - inset * 2}
                      rx={7}
                      fill={PLAYER_COLORS[owner]}
                      fillOpacity={0.86}
                      stroke="#FFFFFF"
                      strokeOpacity={0.22}
                      strokeWidth={1.2}
                      className="transition-opacity duration-150"
                    />
                  );
                })
              )}

              {/* Layer 2: Subtle dashed guide lines for open horizontal edges */}
              {board.horizontalEdges.map((rowArr, r) =>
                rowArr.map((owner, c) => {
                  if (owner !== null) return null;
                  const x1 = SVG_PAD + c * SVG_CELL;
                  const y = SVG_PAD + r * SVG_CELL;
                  return (
                    <line
                      key={`hg-${r}-${c}`}
                      x1={x1}
                      y1={y}
                      x2={x1 + SVG_CELL}
                      y2={y}
                      stroke="#CBD5E1"
                      strokeOpacity={0.26}
                      strokeWidth={2.5}
                      strokeDasharray="6 7"
                      strokeLinecap="round"
                    />
                  );
                })
              )}

              {/* Layer 2b: Subtle dashed guide lines for open vertical edges */}
              {board.verticalEdges.map((rowArr, r) =>
                rowArr.map((owner, c) => {
                  if (owner !== null) return null;
                  const x = SVG_PAD + c * SVG_CELL;
                  const y1 = SVG_PAD + r * SVG_CELL;
                  return (
                    <line
                      key={`vg-${r}-${c}`}
                      x1={x}
                      y1={y1}
                      x2={x}
                      y2={y1 + SVG_CELL}
                      stroke="#CBD5E1"
                      strokeOpacity={0.26}
                      strokeWidth={2.5}
                      strokeDasharray="6 7"
                      strokeLinecap="round"
                    />
                  );
                })
              )}

              {/* Layer 3: Focused edge preview highlight */}
              {footerFocus === null && (() => {
                const edge = focusedEdge;
                const claimed = isEdgeClaimed(board, edge);
                const x1 = SVG_PAD + edge.col * SVG_CELL;
                const y1 = SVG_PAD + edge.row * SVG_CELL;
                const x2 = edge.orientation === 'h' ? x1 + SVG_CELL : x1;
                const y2 = edge.orientation === 'v' ? y1 + SVG_CELL : y1;

                if (claimed) {
                  return (
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#F8FAFC"
                      strokeOpacity={0.55}
                      strokeWidth={13}
                      strokeLinecap="round"
                    />
                  );
                }
                return (
                  <g>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={activeColor}
                      strokeOpacity={0.32}
                      strokeWidth={16}
                      strokeLinecap="round"
                    />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={activeColor}
                      strokeOpacity={0.95}
                      strokeWidth={6.5}
                      strokeDasharray="10 6"
                      strokeLinecap="round"
                    />
                  </g>
                );
              })()}

              {/* Layer 4: Claimed horizontal edges */}
              {board.horizontalEdges.map((rowArr, r) =>
                rowArr.map((owner, c) => {
                  if (owner === null) return null;
                  const x1 = SVG_PAD + c * SVG_CELL;
                  const y = SVG_PAD + r * SVG_CELL;
                  const isLast = isSameEdge(board.lastEdge, {
                    orientation: 'h',
                    row: r,
                    col: c,
                  });
                  return (
                    <g key={`hc-${r}-${c}`}>
                      <line
                        x1={x1}
                        y1={y}
                        x2={x1 + SVG_CELL}
                        y2={y}
                        stroke={PLAYER_COLORS[owner]}
                        strokeWidth={8}
                        strokeLinecap="round"
                      />
                      {isLast && (
                        <line
                          x1={x1 + 8}
                          y1={y}
                          x2={x1 + SVG_CELL - 8}
                          y2={y}
                          stroke="#F8FAFC"
                          strokeOpacity={0.9}
                          strokeWidth={2.5}
                          strokeLinecap="round"
                        />
                      )}
                    </g>
                  );
                })
              )}

              {/* Layer 4b: Claimed vertical edges */}
              {board.verticalEdges.map((rowArr, r) =>
                rowArr.map((owner, c) => {
                  if (owner === null) return null;
                  const x = SVG_PAD + c * SVG_CELL;
                  const y1 = SVG_PAD + r * SVG_CELL;
                  const isLast = isSameEdge(board.lastEdge, {
                    orientation: 'v',
                    row: r,
                    col: c,
                  });
                  return (
                    <g key={`vc-${r}-${c}`}>
                      <line
                        x1={x}
                        y1={y1}
                        x2={x}
                        y2={y1 + SVG_CELL}
                        stroke={PLAYER_COLORS[owner]}
                        strokeWidth={8}
                        strokeLinecap="round"
                      />
                      {isLast && (
                        <line
                          x1={x}
                          y1={y1 + 8}
                          x2={x}
                          y2={y1 + SVG_CELL - 8}
                          stroke="#F8FAFC"
                          strokeOpacity={0.9}
                          strokeWidth={2.5}
                          strokeLinecap="round"
                        />
                      )}
                    </g>
                  );
                })
              )}

              {/* Layer 5: Dots drawn on top so lines join crisply */}
              {Array.from({ length: board.size + 1 }, (_, r) =>
                Array.from({ length: board.size + 1 }, (__, c) => {
                  const highlighted = isDotHighlighted(r, c);
                  return (
                    <g key={`dot-${r}-${c}`}>
                      {highlighted && (
                        <circle
                          cx={SVG_PAD + c * SVG_CELL}
                          cy={SVG_PAD + r * SVG_CELL}
                          r={11}
                          fill={activeColor}
                          fillOpacity={0.32}
                        />
                      )}
                      <circle
                        cx={SVG_PAD + c * SVG_CELL}
                        cy={SVG_PAD + r * SVG_CELL}
                        r={highlighted ? 6.8 : 5.4}
                        fill={highlighted ? '#FFFFFF' : '#E2E8F0'}
                      />
                    </g>
                  );
                })
              )}

              {/* Layer 6: Generous invisible pointer/touch hit targets for open edges */}
              {board.horizontalEdges.map((rowArr, r) =>
                rowArr.map((owner, c) => {
                  if (owner !== null) return null;
                  const x1 = SVG_PAD + c * SVG_CELL + 6;
                  const x2 = SVG_PAD + (c + 1) * SVG_CELL - 6;
                  const y = SVG_PAD + r * SVG_CELL;
                  const edge: EdgeRef = { orientation: 'h', row: r, col: c };
                  return (
                    <line
                      key={`hh-${r}-${c}`}
                      x1={x1}
                      y1={y}
                      x2={x2}
                      y2={y}
                      stroke="transparent"
                      strokeWidth={hitWidth}
                      strokeLinecap="round"
                      className="cursor-pointer"
                      onPointerEnter={() => {
                        if (isPausedRef.current) return;
                        footerFocusRef.current = null;
                        focusedEdgeRef.current = edge;
                        setFooterFocus(null);
                        setFocusedEdge(edge);
                      }}
                      onClick={() => {
                        footerFocusRef.current = null;
                        focusedEdgeRef.current = edge;
                        setFooterFocus(null);
                        setFocusedEdge(edge);
                        attemptClaimEdge(edge);
                      }}
                    />
                  );
                })
              )}

              {board.verticalEdges.map((rowArr, r) =>
                rowArr.map((owner, c) => {
                  if (owner !== null) return null;
                  const x = SVG_PAD + c * SVG_CELL;
                  const y1 = SVG_PAD + r * SVG_CELL + 6;
                  const y2 = SVG_PAD + (r + 1) * SVG_CELL - 6;
                  const edge: EdgeRef = { orientation: 'v', row: r, col: c };
                  return (
                    <line
                      key={`vh-${r}-${c}`}
                      x1={x}
                      y1={y1}
                      x2={x}
                      y2={y2}
                      stroke="transparent"
                      strokeWidth={hitWidth}
                      strokeLinecap="round"
                      className="cursor-pointer"
                      onPointerEnter={() => {
                        if (isPausedRef.current) return;
                        footerFocusRef.current = null;
                        focusedEdgeRef.current = edge;
                        setFooterFocus(null);
                        setFocusedEdge(edge);
                      }}
                      onClick={() => {
                        footerFocusRef.current = null;
                        focusedEdgeRef.current = edge;
                        setFooterFocus(null);
                        setFocusedEdge(edge);
                        attemptClaimEdge(edge);
                      }}
                    />
                  );
                })
              )}
            </svg>
          </div>

          {/* Footer: status cue + guide + Pause / Exit */}
          <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-2 pt-0.5">
            <p className="min-w-0 truncate text-xs text-white/65 sm:text-sm">
              {statusCue ? (
                <span className={PLAYER_TEXT_CLASSES[board.currentPlayer]}>
                  {statusCue}
                </span>
              ) : null}
              <span className="text-white/40">
                {statusCue ? ' · ' : ''}D-pad to move · OK to draw · Back to pause
              </span>
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => {
                  footerFocusRef.current = 'pause';
                  setFooterFocus('pause');
                }}
                onClick={openPause}
                className={`min-h-[44px] min-w-[92px] whitespace-nowrap rounded-xl border px-4 text-sm font-medium transition-colors ${
                  footerFocus === 'pause'
                    ? 'border-sky-300 bg-sky-400/25 text-white ring-2 ring-sky-300/75'
                    : 'border-white/18 bg-white/[0.07] text-white/85 hover:bg-white/15'
                }`}
              >
                Pause
              </button>
              <button
                type="button"
                tabIndex={-1}
                onFocus={() => {
                  footerFocusRef.current = 'exit';
                  setFooterFocus('exit');
                }}
                onClick={exitGame}
                className={`min-h-[44px] min-w-[84px] whitespace-nowrap rounded-xl border px-4 text-sm font-medium transition-colors ${
                  footerFocus === 'exit'
                    ? 'border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/75'
                    : 'border-white/18 bg-white/[0.07] text-white/80 hover:bg-white/15'
                }`}
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      )}

      {isPaused && (
        <ArcadePauseOverlay
          title="Dots and Boxes"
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

DotsAndBoxesOverlay.displayName = 'DotsAndBoxesOverlay';
