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
  getPuzzlePalsState,
  PuzzlePalsMode,
  PuzzlePalsSavedRun,
  PuzzlePalsSize,
  PuzzlePalsState,
  savePuzzlePalsState,
} from '../utils/arcadeScores';
import {
  BearMarkerSvg,
  BunnyMarkerSvg,
  PUZZLE_SCENE_H,
  PUZZLE_SCENE_W,
  PUZZLE_STICKERS,
  PUZZLE_TEMPLATE_COUNT,
  PUZZLE_TEMPLATE_NAMES,
  PuzzleSceneDefs,
  PuzzleStickerSvg,
  shuffleWithSeed,
} from './puzzlePalsScenes';

export type PuzzlePalsDirection = 'up' | 'down' | 'left' | 'right';

export interface PuzzlePalsHandle {
  handleDirection: (dir: PuzzlePalsDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface PuzzlePalsOverlayProps {
  onBackToArcade: () => void;
}

type GamePhase = 'START' | 'PLAYING' | 'COMPLETE';
type FocusRegion = 'board' | 'tray';
type StartRow = 0 | 1 | 2;
type StartAction = 'continue' | 'new' | 'back';
type CompleteAction = 'next' | 'size-up' | 'menu';

type PuzzlePauseItemId =
  | 'toggle-bg'
  | 'toggle-preview'
  | 'continue'
  | 'save-exit'
  | 'exit';

const PAUSE_ITEM_ORDER: readonly PuzzlePauseItemId[] = [
  'toggle-bg',
  'toggle-preview',
  'continue',
  'save-exit',
  'exit',
];
const PAUSE_CONTINUE_INDEX = 2;

const SIZE_OPTIONS: readonly {
  size: PuzzlePalsSize;
  label: string;
  pieces: number;
}[] = [
  { size: 4, label: 'Easy', pieces: 16 },
  { size: 5, label: 'Medium', pieces: 25 },
  { size: 6, label: 'Hard', pieces: 36 },
  { size: 7, label: 'Expert', pieces: 49 },
];

const BOARD_GRID_CLASS: Record<PuzzlePalsSize, string> = {
  4: 'grid-cols-4 grid-rows-4',
  5: 'grid-cols-5 grid-rows-5',
  6: 'grid-cols-6 grid-rows-6',
  7: 'grid-cols-7 grid-rows-7',
};

const TRAY_COLS = 2;
const TRAY_ROWS_WITH_PREVIEW = 2; // 2 cols × 2 rows = 4 pieces per page
const TRAY_ROWS_WITHOUT_PREVIEW = 4; // 2 cols × 4 rows = 8 pieces per page

const HINT_WRONG_THRESHOLD = 4;

function getTrayRows(showPreview: boolean): number {
  return showPreview ? TRAY_ROWS_WITH_PREVIEW : TRAY_ROWS_WITHOUT_PREVIEW;
}

function getTrayPageSize(
  _size: PuzzlePalsSize,
  showPreview: boolean
): number {
  return TRAY_COLS * getTrayRows(showPreview);
}

function createFreshSeed(): number {
  const rand = Math.floor(Math.random() * 0x7fffffff);
  return (rand ^ Date.now()) >>> 0 || 1337;
}

function pickNextTemplate(lastTemplateId?: number): number {
  if (lastTemplateId === undefined) {
    return Math.floor(Math.random() * PUZZLE_TEMPLATE_COUNT);
  }
  const offset = 1 + Math.floor(Math.random() * (PUZZLE_TEMPLATE_COUNT - 1));
  return (lastTemplateId + offset) % PUZZLE_TEMPLATE_COUNT;
}

function getNextSize(size: PuzzlePalsSize): PuzzlePalsSize | null {
  if (size === 4) return 5;
  if (size === 5) return 6;
  if (size === 6) return 7;
  return null;
}

const PuzzleSliceSvg: React.FC<{
  pieceIndex: number;
  size: PuzzlePalsSize;
  className?: string;
}> = React.memo(({ pieceIndex, size, className = 'block h-full w-full' }) => {
  const col = pieceIndex % size;
  const row = Math.floor(pieceIndex / size);
  const w = PUZZLE_SCENE_W / size;
  const h = PUZZLE_SCENE_H / size;
  const x = col * w;
  const y = row * h;
  return (
    <svg
      viewBox={`${x} ${y} ${w} ${h}`}
      className={className}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <use href="#puzzle-scene" />
    </svg>
  );
});

PuzzleSliceSvg.displayName = 'PuzzleSliceSvg';

const StarSparkSvg: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      d="M12 2.5l2.7 5.7 6.3.8-4.6 4.4 1.2 6.2L12 16.6 6.4 19.6l1.2-6.2L3 9l6.3-.8L12 2.5z"
      fill="currentColor"
    />
  </svg>
);

const StickerShelfPreview: React.FC<{
  unlockedIds: readonly string[];
  compact?: boolean;
}> = ({ unlockedIds, compact = false }) => {
  const unlockedSet = useMemo(() => new Set(unlockedIds), [unlockedIds]);
  return (
    <div
      className={`flex flex-wrap items-center justify-center ${
        compact ? 'gap-1.5' : 'gap-2'
      }`}
      aria-label="Unlocked stickers"
    >
      {PUZZLE_STICKERS.map((sticker) => {
        const unlocked = unlockedSet.has(sticker.id);
        return (
          <div
            key={sticker.id}
            title={unlocked ? sticker.label : `Locked (${sticker.unlockAt})`}
            className={`flex items-center justify-center rounded-xl border ${
              compact ? 'h-8 w-8' : 'h-10 w-10'
            } ${
              unlocked
                ? 'border-amber-300/40 bg-white/10'
                : 'border-white/10 bg-white/[0.03] opacity-55'
            }`}
          >
            <PuzzleStickerSvg
              id={sticker.id}
              unlocked={unlocked}
              className={compact ? 'h-6 w-6' : 'h-7 w-7'}
            />
          </div>
        );
      })}
    </div>
  );
};

export const PuzzlePalsOverlay = forwardRef<
  PuzzlePalsHandle,
  PuzzlePalsOverlayProps
>(({ onBackToArcade }, ref) => {
  const initialStore = useMemo(() => getPuzzlePalsState(), []);

  const [storeState, setStoreState] = useState<PuzzlePalsState>(initialStore);
  const [phase, setPhase] = useState<GamePhase>('START');
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [pauseFocus, setPauseFocus] = useState<number>(0);

  // Start screen state
  const [selectedSize, setSelectedSize] = useState<PuzzlePalsSize>(
    initialStore.preferredSize
  );
  const [selectedMode, setSelectedMode] = useState<PuzzlePalsMode>(
    initialStore.preferredMode
  );
  const [showBoardBackground, setShowBoardBackground] = useState<boolean>(
    initialStore.showBoardBackground
  );
  const [showTrayPreview, setShowTrayPreview] = useState<boolean>(
    initialStore.showTrayPreview
  );
  // 2D focus grid for the Setup menu:
  // Row 0: [Easy, Medium, 2P Co-op, Solo]
  // Row 1: [Hard, Expert, Board BG, Tray Preview]
  // Row 2: [...startActions]
  const [startRow, setStartRow] = useState<StartRow>(2);
  const [startCol, setStartCol] = useState<number>(0);

  // Active puzzle state
  const [size, setSize] = useState<PuzzlePalsSize>(
    initialStore.savedRun?.size ?? initialStore.preferredSize
  );
  const [mode, setMode] = useState<PuzzlePalsMode>(
    initialStore.savedRun?.mode ?? initialStore.preferredMode
  );
  const [seed, setSeed] = useState<number>(
    initialStore.savedRun?.seed ?? 1024
  );
  const [templateId, setTemplateId] = useState<number>(
    initialStore.savedRun?.templateId ?? 0
  );
  const [placedSet, setPlacedSet] = useState<Set<number>>(
    () => new Set(initialStore.savedRun?.placedIndices ?? [])
  );
  const [trayOrder, setTrayOrder] = useState<number[]>(
    () => initialStore.savedRun?.trayOrder ?? []
  );
  const [currentTurn, setCurrentTurn] = useState<1 | 2>(
    initialStore.savedRun?.currentTurn ?? 1
  );
  const [wrongStreak, setWrongStreak] = useState<number>(
    initialStore.savedRun?.wrongStreak ?? 0
  );

  // Navigation & feedback state
  const [focusRegion, setFocusRegion] = useState<FocusRegion>('tray');
  const [boardCursor, setBoardCursor] = useState<number>(0);
  const [trayPage, setTrayPage] = useState<number>(0);
  const [trayCursor, setTrayCursor] = useState<number>(0); // index inside current page (0..pageItems.length-1)
  const [heldPieceIdx, setHeldPieceIdx] = useState<number | null>(null);
  const [snapSlotIdx, setSnapSlotIdx] = useState<number | null>(null);
  const [wobbleSlotIdx, setWobbleSlotIdx] = useState<number | null>(null);
  const [hintSlotIdx, setHintSlotIdx] = useState<number | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string>('');
  const [showCelebrationBurst, setShowCelebrationBurst] = useState<boolean>(false);
  const [newlyUnlockedSticker, setNewlyUnlockedSticker] = useState<string | null>(
    null
  );
  const [completeFocusIdx, setCompleteFocusIdx] = useState<number>(0);

  // Refs mirroring state for zero-stale input handling
  const storeStateRef = useRef<PuzzlePalsState>(storeState);
  storeStateRef.current = storeState;
  const phaseRef = useRef<GamePhase>(phase);
  phaseRef.current = phase;
  const isPausedRef = useRef<boolean>(isPaused);
  isPausedRef.current = isPaused;
  const pauseFocusRef = useRef<number>(pauseFocus);
  pauseFocusRef.current = pauseFocus;
  const selectedSizeRef = useRef<PuzzlePalsSize>(selectedSize);
  selectedSizeRef.current = selectedSize;
  const selectedModeRef = useRef<PuzzlePalsMode>(selectedMode);
  selectedModeRef.current = selectedMode;
  const showBoardBgRef = useRef<boolean>(showBoardBackground);
  showBoardBgRef.current = showBoardBackground;
  const showTrayPreviewRef = useRef<boolean>(showTrayPreview);
  showTrayPreviewRef.current = showTrayPreview;
  const startRowRef = useRef<StartRow>(startRow);
  startRowRef.current = startRow;
  const startColRef = useRef<number>(startCol);
  startColRef.current = startCol;

  const sizeRef = useRef<PuzzlePalsSize>(size);
  sizeRef.current = size;
  const modeRef = useRef<PuzzlePalsMode>(mode);
  modeRef.current = mode;
  const seedRef = useRef<number>(seed);
  seedRef.current = seed;
  const templateIdRef = useRef<number>(templateId);
  templateIdRef.current = templateId;
  const placedSetRef = useRef<Set<number>>(placedSet);
  placedSetRef.current = placedSet;
  const trayOrderRef = useRef<number[]>(trayOrder);
  trayOrderRef.current = trayOrder;
  const currentTurnRef = useRef<1 | 2>(currentTurn);
  currentTurnRef.current = currentTurn;
  const wrongStreakRef = useRef<number>(wrongStreak);
  wrongStreakRef.current = wrongStreak;

  const focusRegionRef = useRef<FocusRegion>(focusRegion);
  focusRegionRef.current = focusRegion;
  const boardCursorRef = useRef<number>(boardCursor);
  boardCursorRef.current = boardCursor;
  const trayPageRef = useRef<number>(trayPage);
  trayPageRef.current = trayPage;
  const trayCursorRef = useRef<number>(trayCursor);
  trayCursorRef.current = trayCursor;
  const heldPieceRef = useRef<number | null>(heldPieceIdx);
  heldPieceRef.current = heldPieceIdx;
  const completeFocusRef = useRef<number>(completeFocusIdx);
  completeFocusRef.current = completeFocusIdx;

  const suspendedRef = useRef<boolean>(false);
  const timersRef = useRef<Set<number>>(new Set());
  const onBackToArcadeRef = useRef(onBackToArcade);
  onBackToArcadeRef.current = onBackToArcade;

  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current.clear();
  }, []);

  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    if (suspendedRef.current) return;
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      if (suspendedRef.current || isPausedRef.current) return;
      fn();
    }, ms);
    timersRef.current.add(id);
  }, []);

  const clearTransientFeedback = useCallback(() => {
    setSnapSlotIdx(null);
    setWobbleSlotIdx(null);
    setHintSlotIdx(null);
    setShowCelebrationBurst(false);
  }, []);

  const getStartActions = useCallback((): StartAction[] => {
    const actions: StartAction[] = [];
    if (storeStateRef.current.savedRun) {
      actions.push('continue');
    }
    actions.push('new', 'back');
    return actions;
  }, []);

  const getCompleteActions = useCallback((): CompleteAction[] => {
    const list: CompleteAction[] = ['next'];
    if (getNextSize(sizeRef.current) !== null) {
      list.push('size-up');
    }
    list.push('menu');
    return list;
  }, []);

  const persistCurrentRun = useCallback(
    (overrides?: {
      size?: PuzzlePalsSize;
      mode?: PuzzlePalsMode;
      seed?: number;
      templateId?: number;
      placedIndices?: number[];
      trayOrder?: number[];
      currentTurn?: 1 | 2;
      wrongStreak?: number;
    }) => {
      const s = overrides?.size ?? sizeRef.current;
      const m = overrides?.mode ?? modeRef.current;
      const sd = overrides?.seed ?? seedRef.current;
      const tpl = overrides?.templateId ?? templateIdRef.current;
      const placed = overrides?.placedIndices ?? Array.from(placedSetRef.current);
      const tray = overrides?.trayOrder ?? trayOrderRef.current;
      const turn: 1 | 2 =
        m === 'solo' ? 1 : overrides?.currentTurn ?? currentTurnRef.current;
      const misses = overrides?.wrongStreak ?? wrongStreakRef.current;

      const savedRun: PuzzlePalsSavedRun = {
        size: s,
        seed: sd,
        templateId: tpl,
        placedIndices: placed,
        trayOrder: tray,
        currentTurn: turn,
        wrongStreak: misses,
        mode: m,
      };

      const nextStore = savePuzzlePalsState({
        ...storeStateRef.current,
        preferredSize: selectedSizeRef.current,
        preferredMode: selectedModeRef.current,
        showBoardBackground: showBoardBgRef.current,
        showTrayPreview: showTrayPreviewRef.current,
        lastTemplateId: tpl,
        savedRun,
      });
      storeStateRef.current = nextStore;
      setStoreState(nextStore);
    },
    []
  );

  const persistPreferences = useCallback(
    (
      nextSize: PuzzlePalsSize,
      nextMode: PuzzlePalsMode,
      nextShowBg: boolean = showBoardBgRef.current,
      nextShowPreview: boolean = showTrayPreviewRef.current
    ) => {
      const nextStore = savePuzzlePalsState({
        ...storeStateRef.current,
        preferredSize: nextSize,
        preferredMode: nextMode,
        showBoardBackground: nextShowBg,
        showTrayPreview: nextShowPreview,
      });
      storeStateRef.current = nextStore;
      setStoreState(nextStore);
    },
    []
  );

  const toggleBoardBackground = useCallback(() => {
    const next = !showBoardBgRef.current;
    showBoardBgRef.current = next;
    setShowBoardBackground(next);
    persistPreferences(
      selectedSizeRef.current,
      selectedModeRef.current,
      next,
      showTrayPreviewRef.current
    );
  }, [persistPreferences]);

  const toggleTrayPreview = useCallback(() => {
    const oldPreview = showTrayPreviewRef.current;
    const nextPreview = !oldPreview;
    const oldPageSize = getTrayPageSize(sizeRef.current, oldPreview);
    const newPageSize = getTrayPageSize(sizeRef.current, nextPreview);
    const absIdx = trayPageRef.current * oldPageSize + trayCursorRef.current;
    const trayLen = trayOrderRef.current.length;
    const clampedAbs =
      trayLen > 0 ? Math.max(0, Math.min(trayLen - 1, absIdx)) : 0;
    const nextPage = trayLen > 0 ? Math.floor(clampedAbs / newPageSize) : 0;
    const nextCursor = trayLen > 0 ? clampedAbs % newPageSize : 0;

    showTrayPreviewRef.current = nextPreview;
    trayPageRef.current = nextPage;
    trayCursorRef.current = nextCursor;
    setShowTrayPreview(nextPreview);
    setTrayPage(nextPage);
    setTrayCursor(nextCursor);
    persistPreferences(
      selectedSizeRef.current,
      selectedModeRef.current,
      showBoardBgRef.current,
      nextPreview
    );
  }, [persistPreferences]);

  const startNewPuzzle = useCallback(
    (targetSize: PuzzlePalsSize, targetMode: PuzzlePalsMode) => {
      clearAllTimers();
      clearTransientFeedback();
      const nextSeed = createFreshSeed();
      const nextTpl = pickNextTemplate(storeStateRef.current.lastTemplateId);
      const total = targetSize * targetSize;
      const allIndices = Array.from({ length: total }, (_, i) => i);
      const shuffledTray = shuffleWithSeed(allIndices, nextSeed);

      sizeRef.current = targetSize;
      modeRef.current = targetMode;
      seedRef.current = nextSeed;
      templateIdRef.current = nextTpl;
      placedSetRef.current = new Set();
      trayOrderRef.current = shuffledTray;
      currentTurnRef.current = 1;
      wrongStreakRef.current = 0;
      selectedSizeRef.current = targetSize;
      selectedModeRef.current = targetMode;
      focusRegionRef.current = 'tray';
      boardCursorRef.current = 0;
      trayPageRef.current = 0;
      trayCursorRef.current = 0;
      heldPieceRef.current = null;
      isPausedRef.current = false;
      phaseRef.current = 'PLAYING';

      setSize(targetSize);
      setMode(targetMode);
      setSeed(nextSeed);
      setTemplateId(nextTpl);
      setPlacedSet(new Set());
      setTrayOrder(shuffledTray);
      setCurrentTurn(1);
      setWrongStreak(0);
      setSelectedSize(targetSize);
      setSelectedMode(targetMode);
      setFocusRegion('tray');
      setBoardCursor(0);
      setTrayPage(0);
      setTrayCursor(0);
      setHeldPieceIdx(null);
      setFeedbackMsg('');
      setNewlyUnlockedSticker(null);
      setIsPaused(false);
      setPhase('PLAYING');

      persistCurrentRun({
        size: targetSize,
        mode: targetMode,
        seed: nextSeed,
        templateId: nextTpl,
        placedIndices: [],
        trayOrder: shuffledTray,
        currentTurn: 1,
        wrongStreak: 0,
      });
    },
    [clearAllTimers, clearTransientFeedback, persistCurrentRun]
  );

  const continueSavedPuzzle = useCallback(() => {
    const saved = storeStateRef.current.savedRun;
    if (!saved) {
      startNewPuzzle(selectedSizeRef.current, selectedModeRef.current);
      return;
    }
    clearAllTimers();
    clearTransientFeedback();
    const placed = new Set(saved.placedIndices);
    const turn: 1 | 2 = saved.mode === 'solo' ? 1 : saved.currentTurn;

    sizeRef.current = saved.size;
    modeRef.current = saved.mode;
    seedRef.current = saved.seed;
    templateIdRef.current = saved.templateId;
    placedSetRef.current = placed;
    trayOrderRef.current = [...saved.trayOrder];
    currentTurnRef.current = turn;
    wrongStreakRef.current = saved.wrongStreak;
    focusRegionRef.current = 'tray';
    boardCursorRef.current = 0;
    trayPageRef.current = 0;
    trayCursorRef.current = 0;
    heldPieceRef.current = null;
    isPausedRef.current = false;
    phaseRef.current = 'PLAYING';

    setSize(saved.size);
    setMode(saved.mode);
    setSeed(saved.seed);
    setTemplateId(saved.templateId);
    setPlacedSet(placed);
    setTrayOrder([...saved.trayOrder]);
    setCurrentTurn(turn);
    setWrongStreak(saved.wrongStreak);
    setFocusRegion('tray');
    setBoardCursor(0);
    setTrayPage(0);
    setTrayCursor(0);
    setHeldPieceIdx(null);
    setFeedbackMsg('');
    setNewlyUnlockedSticker(null);
    setIsPaused(false);
    setPhase('PLAYING');
  }, [clearAllTimers, clearTransientFeedback, startNewPuzzle]);

  const triggerHintForPiece = useCallback(
    (pieceIdx: number | null) => {
      if (pieceIdx === null) return;
      if (placedSetRef.current.has(pieceIdx)) return;
      setHintSlotIdx(pieceIdx);
      scheduleTimeout(() => {
        setHintSlotIdx((prev) => (prev === pieceIdx ? null : prev));
      }, 1050);
    },
    [scheduleTimeout]
  );

  const attemptPlacement = useCallback(
    (slotIdx: number) => {
      const held = heldPieceRef.current;
      if (held === null) return;
      if (placedSetRef.current.has(slotIdx)) return;

      const curSize = sizeRef.current;
      const curMode = modeRef.current;
      const total = curSize * curSize;
      const nextTurn: 1 | 2 =
        curMode === 'solo' ? 1 : currentTurnRef.current === 1 ? 2 : 1;

      if (held === slotIdx) {
        // Correct match!
        const nextPlaced = new Set(placedSetRef.current);
        nextPlaced.add(slotIdx);
        const nextTray = trayOrderRef.current.filter((p) => p !== held);

        placedSetRef.current = nextPlaced;
        trayOrderRef.current = nextTray;
        heldPieceRef.current = null;
        wrongStreakRef.current = 0;

        setPlacedSet(nextPlaced);
        setTrayOrder(nextTray);
        setHeldPieceIdx(null);
        setWrongStreak(0);
        setHintSlotIdx(null);
        setSnapSlotIdx(slotIdx);
        scheduleTimeout(() => {
          setSnapSlotIdx((prev) => (prev === slotIdx ? null : prev));
        }, 420);

        if (nextPlaced.size >= total) {
          // Puzzle completed!
          const curStore = storeStateRef.current;
          const nextCompleted = curStore.completedCount + 1;
          const nextLargest = Math.max(curStore.largestSize, curSize) as
            | 0
            | PuzzlePalsSize;
          const nextUnlocked = [...curStore.unlockedStickers];
          let unlockedNow: string | null = null;
          for (const st of PUZZLE_STICKERS) {
            if (nextCompleted >= st.unlockAt && !nextUnlocked.includes(st.id)) {
              nextUnlocked.push(st.id);
              unlockedNow = st.id;
              break;
            }
          }

          const updatedStore = savePuzzlePalsState({
            completedCount: nextCompleted,
            largestSize: nextLargest,
            unlockedStickers: nextUnlocked,
            preferredSize: curSize,
            preferredMode: curMode,
            showBoardBackground: showBoardBgRef.current,
            showTrayPreview: showTrayPreviewRef.current,
            lastTemplateId: templateIdRef.current,
          });
          storeStateRef.current = updatedStore;
          setStoreState(updatedStore);
          setNewlyUnlockedSticker(unlockedNow);
          setFeedbackMsg('');
          completeFocusRef.current = 0;
          setCompleteFocusIdx(0);
          phaseRef.current = 'COMPLETE';
          setPhase('COMPLETE');
          setShowCelebrationBurst(true);
          scheduleTimeout(() => {
            setShowCelebrationBurst(false);
          }, 1100);
          return;
        }

        // Continue play — clamp tray page & cursor, flip turn
        const pageSize = getTrayPageSize(curSize, showTrayPreviewRef.current);
        const totalPages = Math.max(1, Math.ceil(nextTray.length / pageSize));
        const nextPage = Math.min(trayPageRef.current, totalPages - 1);
        const pageCount = Math.max(
          0,
          Math.min(pageSize, nextTray.length - nextPage * pageSize)
        );
        const nextCursor = pageCount > 0 ? Math.min(trayCursorRef.current, pageCount - 1) : 0;

        trayPageRef.current = nextPage;
        trayCursorRef.current = nextCursor;
        currentTurnRef.current = nextTurn;
        focusRegionRef.current = 'tray';

        setTrayPage(nextPage);
        setTrayCursor(nextCursor);
        setCurrentTurn(nextTurn);
        setFocusRegion('tray');
        setFeedbackMsg('Great fit!');
        scheduleTimeout(() => {
          setFeedbackMsg((prev) => (prev === 'Great fit!' ? '' : prev));
        }, 900);

        persistCurrentRun({
          placedIndices: Array.from(nextPlaced),
          trayOrder: nextTray,
          currentTurn: nextTurn,
          wrongStreak: 0,
        });
        return;
      }

      // Wrong slot — gentle wobble, return piece to tray, alternate turn
      const nextMisses = wrongStreakRef.current + 1;
      wrongStreakRef.current = nextMisses;
      heldPieceRef.current = null;
      currentTurnRef.current = nextTurn;
      focusRegionRef.current = 'tray';

      // Move cursor to the returned piece inside the tray so hint pulse is intuitive
      const returnedIdx = trayOrderRef.current.indexOf(held);
      const pageSize = getTrayPageSize(curSize, showTrayPreviewRef.current);
      if (returnedIdx >= 0) {
        const pPage = Math.floor(returnedIdx / pageSize);
        const pCursor = returnedIdx % pageSize;
        trayPageRef.current = pPage;
        trayCursorRef.current = pCursor;
        setTrayPage(pPage);
        setTrayCursor(pCursor);
      }

      setHeldPieceIdx(null);
      setWrongStreak(nextMisses);
      setCurrentTurn(nextTurn);
      setFocusRegion('tray');
      setWobbleSlotIdx(slotIdx);
      setFeedbackMsg('Try another spot!');
      scheduleTimeout(() => {
        setWobbleSlotIdx((prev) => (prev === slotIdx ? null : prev));
      }, 460);
      scheduleTimeout(() => {
        setFeedbackMsg((prev) => (prev === 'Try another spot!' ? '' : prev));
      }, 1100);

      if (nextMisses >= HINT_WRONG_THRESHOLD) {
        triggerHintForPiece(held);
      }

      persistCurrentRun({
        currentTurn: nextTurn,
        wrongStreak: nextMisses,
      });
    },
    [persistCurrentRun, scheduleTimeout, triggerHintForPiece]
  );

  const openPause = useCallback(() => {
    clearAllTimers();
    clearTransientFeedback();
    isPausedRef.current = true;
    pauseFocusRef.current = PAUSE_CONTINUE_INDEX;
    setPauseFocus(PAUSE_CONTINUE_INDEX);
    setIsPaused(true);
  }, [clearAllTimers, clearTransientFeedback]);

  const resumeFromPause = useCallback(() => {
    isPausedRef.current = false;
    setIsPaused(false);
  }, []);

  const exitToArcade = useCallback(() => {
    clearAllTimers();
    clearTransientFeedback();
    isPausedRef.current = false;
    setIsPaused(false);
    onBackToArcadeRef.current();
  }, [clearAllTimers, clearTransientFeedback]);

  const handlePauseSelect = useCallback(
    (id: PuzzlePauseItemId) => {
      if (id === 'toggle-bg') {
        toggleBoardBackground();
        return;
      }
      if (id === 'toggle-preview') {
        toggleTrayPreview();
        return;
      }
      if (id === 'continue') {
        resumeFromPause();
        return;
      }
      if (id === 'save-exit') {
        if (phaseRef.current === 'PLAYING') {
          persistCurrentRun();
        }
        exitToArcade();
        return;
      }
      if (id === 'exit') {
        exitToArcade();
      }
    },
    [
      exitToArcade,
      persistCurrentRun,
      resumeFromPause,
      toggleBoardBackground,
      toggleTrayPreview,
    ]
  );

  const pickUpOrSwapTrayPiece = useCallback(
    (pieceIdx: number) => {
      heldPieceRef.current = pieceIdx;
      setHeldPieceIdx(pieceIdx);
      setFeedbackMsg('');
      // Jump straight onto the board so kids can steer the held piece immediately
      focusRegionRef.current = 'board';
      setFocusRegion('board');
      // Ensure board cursor lands on an empty slot if current one is locked
      if (placedSetRef.current.has(boardCursorRef.current)) {
        const total = sizeRef.current * sizeRef.current;
        for (let i = 0; i < total; i++) {
          if (!placedSetRef.current.has(i)) {
            boardCursorRef.current = i;
            setBoardCursor(i);
            break;
          }
        }
      }
      if (wrongStreakRef.current >= HINT_WRONG_THRESHOLD) {
        triggerHintForPiece(pieceIdx);
      }
    },
    [triggerHintForPiece]
  );

  const handleDirection = useCallback(
    (dir: PuzzlePalsDirection) => {
      if (isPausedRef.current) {
        if (dir === 'up') {
          setPauseFocus((prev) => {
            const next =
              (prev - 1 + PAUSE_ITEM_ORDER.length) % PAUSE_ITEM_ORDER.length;
            pauseFocusRef.current = next;
            return next;
          });
        } else if (dir === 'down') {
          setPauseFocus((prev) => {
            const next = (prev + 1) % PAUSE_ITEM_ORDER.length;
            pauseFocusRef.current = next;
            return next;
          });
        } else if (dir === 'left' || dir === 'right') {
          const item = PAUSE_ITEM_ORDER[pauseFocusRef.current];
          if (item === 'toggle-bg') toggleBoardBackground();
          else if (item === 'toggle-preview') toggleTrayPreview();
        }
        return;
      }

      if (phaseRef.current === 'START') {
        const actions = getStartActions();
        const row = startRowRef.current;
        const col = startColRef.current;
        const moveFocus = (nextRow: StartRow, nextCol: number) => {
          startRowRef.current = nextRow;
          startColRef.current = nextCol;
          setStartRow(nextRow);
          setStartCol(nextCol);
        };

        if (row === 0 || row === 1) {
          if (dir === 'left') {
            moveFocus(row, (col - 1 + 4) % 4);
          } else if (dir === 'right') {
            moveFocus(row, (col + 1) % 4);
          } else if (dir === 'up') {
            if (row === 1) moveFocus(0, col);
          } else if (dir === 'down') {
            if (row === 0) {
              moveFocus(1, col);
            } else {
              const targetActionCol =
                actions.length === 3
                  ? col === 0
                    ? 0
                    : col <= 2
                    ? 1
                    : 2
                  : col < 2
                  ? 0
                  : 1;
              moveFocus(2, targetActionCol);
            }
          }
          return;
        }

        // Row 2: primary action buttons
        const clampedCol = Math.min(Math.max(col, 0), Math.max(0, actions.length - 1));
        if (dir === 'left') {
          moveFocus(2, (clampedCol - 1 + actions.length) % actions.length);
        } else if (dir === 'right') {
          moveFocus(2, (clampedCol + 1) % actions.length);
        } else if (dir === 'up') {
          const targetCol =
            actions.length === 3
              ? ([0, 1, 3][clampedCol] ?? 1)
              : clampedCol === 0
              ? 1
              : 2;
          moveFocus(1, targetCol);
        }
        return;
      }

      if (phaseRef.current === 'COMPLETE') {
        const actions = getCompleteActions();
        if (dir === 'left' || dir === 'up') {
          const next = (completeFocusRef.current - 1 + actions.length) % actions.length;
          completeFocusRef.current = next;
          setCompleteFocusIdx(next);
        } else if (dir === 'right' || dir === 'down') {
          const next = (completeFocusRef.current + 1) % actions.length;
          completeFocusRef.current = next;
          setCompleteFocusIdx(next);
        }
        return;
      }

      // PLAYING — board (left) + vertical piece tray (right)
      const curSize = sizeRef.current;
      const trayRows = getTrayRows(showTrayPreviewRef.current);
      const pageSize = TRAY_COLS * trayRows;
      const trayLen = trayOrderRef.current.length;
      const totalPages = Math.max(1, Math.ceil(trayLen / pageSize));
      const curPage = Math.min(trayPageRef.current, totalPages - 1);
      const pageStart = curPage * pageSize;
      const pageLen = Math.max(0, Math.min(pageSize, trayLen - pageStart));
      const visibleTrayRows = Math.max(1, Math.ceil(pageLen / TRAY_COLS));

      if (focusRegionRef.current === 'board') {
        const row = Math.floor(boardCursorRef.current / curSize);
        const col = boardCursorRef.current % curSize;
        if (dir === 'left' && col > 0) {
          const next = boardCursorRef.current - 1;
          boardCursorRef.current = next;
          setBoardCursor(next);
        } else if (dir === 'right') {
          if (col < curSize - 1) {
            const next = boardCursorRef.current + 1;
            boardCursorRef.current = next;
            setBoardCursor(next);
          } else if (pageLen > 0) {
            // Cross right into the vertical tray (left column of matching row)
            const targetRow = Math.min(
              visibleTrayRows - 1,
              Math.round((row / Math.max(1, curSize - 1)) * (visibleTrayRows - 1))
            );
            const nextTrayIdx = Math.min(pageLen - 1, targetRow * TRAY_COLS);
            trayCursorRef.current = nextTrayIdx;
            focusRegionRef.current = 'tray';
            setTrayCursor(nextTrayIdx);
            setFocusRegion('tray');
          }
        } else if (dir === 'up' && row > 0) {
          const next = boardCursorRef.current - curSize;
          boardCursorRef.current = next;
          setBoardCursor(next);
        } else if (dir === 'down' && row < curSize - 1) {
          const next = boardCursorRef.current + curSize;
          boardCursorRef.current = next;
          setBoardCursor(next);
        }
        return;
      }

      // Vertical tray region (preview block is non-focusable and skipped automatically)
      if (pageLen === 0) {
        focusRegionRef.current = 'board';
        setFocusRegion('board');
        return;
      }
      const curIdx = Math.min(trayCursorRef.current, pageLen - 1);
      const tRow = Math.floor(curIdx / TRAY_COLS);
      const tCol = curIdx % TRAY_COLS;

      if (dir === 'left') {
        if (tCol > 0) {
          const next = curIdx - 1;
          trayCursorRef.current = next;
          setTrayCursor(next);
        } else {
          // Cross left onto the rightmost column of the board
          const targetRow = Math.min(
            curSize - 1,
            Math.round((tRow / Math.max(1, visibleTrayRows - 1)) * (curSize - 1))
          );
          const nextBoard = targetRow * curSize + (curSize - 1);
          boardCursorRef.current = nextBoard;
          focusRegionRef.current = 'board';
          setBoardCursor(nextBoard);
          setFocusRegion('board');
        }
        return;
      }

      if (dir === 'right') {
        if (tCol < TRAY_COLS - 1 && curIdx + 1 < pageLen) {
          const next = curIdx + 1;
          trayCursorRef.current = next;
          setTrayCursor(next);
        }
        return;
      }

      if (dir === 'up') {
        if (tRow > 0) {
          const next = curIdx - TRAY_COLS;
          trayCursorRef.current = next;
          setTrayCursor(next);
        } else if (curPage > 0) {
          const nextPage = curPage - 1;
          const nextPageLen = Math.min(pageSize, trayLen - nextPage * pageSize);
          const lastRow = Math.max(0, Math.ceil(nextPageLen / TRAY_COLS) - 1);
          const nextIdx = Math.min(nextPageLen - 1, lastRow * TRAY_COLS + tCol);
          trayPageRef.current = nextPage;
          trayCursorRef.current = nextIdx;
          setTrayPage(nextPage);
          setTrayCursor(nextIdx);
        }
        return;
      }

      if (dir === 'down') {
        if (tRow < trayRows - 1 && curIdx + TRAY_COLS < pageLen) {
          const next = curIdx + TRAY_COLS;
          trayCursorRef.current = next;
          setTrayCursor(next);
        } else if (curPage < totalPages - 1) {
          const nextPage = curPage + 1;
          const nextPageLen = Math.min(pageSize, trayLen - nextPage * pageSize);
          const nextIdx = Math.min(nextPageLen - 1, tCol);
          trayPageRef.current = nextPage;
          trayCursorRef.current = nextIdx;
          setTrayPage(nextPage);
          setTrayCursor(nextIdx);
        }
      }
    },
    [
      getCompleteActions,
      getStartActions,
      persistPreferences,
      toggleBoardBackground,
      toggleTrayPreview,
    ]
  );

  const handleConfirm = useCallback(() => {
    if (isPausedRef.current) {
      const item = PAUSE_ITEM_ORDER[pauseFocusRef.current];
      if (item) handlePauseSelect(item);
      return;
    }

    if (phaseRef.current === 'START') {
      const row = startRowRef.current;
      const col = startColRef.current;
      if (row === 0 || row === 1) {
        if (col === 0 || col === 1) {
          const sizeOpt = SIZE_OPTIONS[row * 2 + col];
          if (sizeOpt) {
            selectedSizeRef.current = sizeOpt.size;
            setSelectedSize(sizeOpt.size);
            persistPreferences(sizeOpt.size, selectedModeRef.current);
          }
          return;
        }
        if (row === 0) {
          const nextMode: PuzzlePalsMode = col === 2 ? 'coop' : 'solo';
          selectedModeRef.current = nextMode;
          setSelectedMode(nextMode);
          persistPreferences(selectedSizeRef.current, nextMode);
          return;
        }
        if (col === 2) {
          toggleBoardBackground();
        } else {
          toggleTrayPreview();
        }
        return;
      }
      const actions = getStartActions();
      const chosen = actions[Math.min(Math.max(col, 0), Math.max(0, actions.length - 1))] ?? 'new';
      if (chosen === 'continue') continueSavedPuzzle();
      else if (chosen === 'new') startNewPuzzle(selectedSizeRef.current, selectedModeRef.current);
      else exitToArcade();
      return;
    }

    if (phaseRef.current === 'COMPLETE') {
      const actions = getCompleteActions();
      const chosen = actions[completeFocusRef.current] ?? 'next';
      if (chosen === 'next') {
        startNewPuzzle(sizeRef.current, modeRef.current);
      } else if (chosen === 'size-up') {
        const up = getNextSize(sizeRef.current) ?? sizeRef.current;
        startNewPuzzle(up, modeRef.current);
      } else {
        exitToArcade();
      }
      return;
    }

    // PLAYING
    if (focusRegionRef.current === 'tray') {
      const pageSize = getTrayPageSize(
        sizeRef.current,
        showTrayPreviewRef.current
      );
      const absoluteIdx = trayPageRef.current * pageSize + trayCursorRef.current;
      const pieceIdx = trayOrderRef.current[absoluteIdx];
      if (pieceIdx !== undefined) {
        pickUpOrSwapTrayPiece(pieceIdx);
      }
      return;
    }

    // Board region
    if (heldPieceRef.current !== null) {
      attemptPlacement(boardCursorRef.current);
    } else if (trayOrderRef.current.length > 0) {
      focusRegionRef.current = 'tray';
      setFocusRegion('tray');
    }
  }, [
    attemptPlacement,
    continueSavedPuzzle,
    exitToArcade,
    getCompleteActions,
    getStartActions,
    handlePauseSelect,
    pickUpOrSwapTrayPiece,
    startNewPuzzle,
    toggleBoardBackground,
    toggleTrayPreview,
  ]);

  const handleBack = useCallback(() => {
    if (isPausedRef.current) {
      resumeFromPause();
      return;
    }
    if (phaseRef.current === 'PLAYING') {
      // Back while holding a piece returns it to the tray WITHOUT consuming the turn
      if (heldPieceRef.current !== null) {
        heldPieceRef.current = null;
        setHeldPieceIdx(null);
        focusRegionRef.current = 'tray';
        setFocusRegion('tray');
        setFeedbackMsg('');
        return;
      }
      openPause();
      return;
    }
    exitToArcade();
  }, [exitToArcade, openPause, resumeFromPause]);

  const handleHome = useCallback((): boolean => {
    if (phaseRef.current === 'PLAYING' && !isPausedRef.current) {
      persistCurrentRun();
      openPause();
      return true;
    }
    return false;
  }, [openPause, persistCurrentRun]);

  useImperativeHandle(
    ref,
    () => ({ handleDirection, handleConfirm, handleBack, handleHome }),
    [handleDirection, handleConfirm, handleBack, handleHome]
  );

  // Isolate extra keys (WASD / Space / Backspace while paused) without double-firing Arrows/Enter
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPausedRef.current) {
        if (e.key === 'Escape' || e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      if (phaseRef.current !== 'PLAYING') return;
      if (e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        handleConfirm();
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'w' || lower === 'a' || lower === 's' || lower === 'd') {
        e.preventDefault();
        e.stopPropagation();
        if (lower === 'w') handleDirection('up');
        else if (lower === 's') handleDirection('down');
        else if (lower === 'a') handleDirection('left');
        else handleDirection('right');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleConfirm, handleDirection]);

  // Background suspension guardrails (cancel timers, resume cleanly)
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        suspendedRef.current = true;
        clearAllTimers();
      } else {
        suspendedRef.current = false;
      }
    };
    const onPageHide = () => {
      suspendedRef.current = true;
      clearAllTimers();
    };
    const onPageShow = () => {
      suspendedRef.current = false;
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('tv-app-background', onPageHide);
    window.addEventListener('tv-app-foreground', onPageShow);
    return () => {
      suspendedRef.current = true;
      clearAllTimers();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('tv-app-background', onPageHide);
      window.removeEventListener('tv-app-foreground', onPageShow);
      placedSetRef.current.clear();
      trayOrderRef.current = [];
      heldPieceRef.current = null;
    };
  }, [clearAllTimers]);

  const changeTrayPage = useCallback((delta: -1 | 1) => {
    const pageSize = getTrayPageSize(
      sizeRef.current,
      showTrayPreviewRef.current
    );
    const totalPages = Math.max(1, Math.ceil(trayOrderRef.current.length / pageSize));
    const nextPage = Math.max(0, Math.min(totalPages - 1, trayPageRef.current + delta));
    trayPageRef.current = nextPage;
    trayCursorRef.current = 0;
    focusRegionRef.current = 'tray';
    setTrayPage(nextPage);
    setTrayCursor(0);
    setFocusRegion('tray');
  }, []);

  // Derived render values
  const totalPieces = size * size;
  const placedCount = placedSet.size;
  const trayRows = getTrayRows(showTrayPreview);
  const trayPageSize = TRAY_COLS * trayRows;
  const totalPages = Math.max(1, Math.ceil(trayOrder.length / trayPageSize));
  const safeTrayPage = Math.min(trayPage, totalPages - 1);
  const pageItems = trayOrder.slice(
    safeTrayPage * trayPageSize,
    safeTrayPage * trayPageSize + trayPageSize
  );
  const startActions = getStartActions();
  const completeActions = getCompleteActions();
  const activeTemplateName =
    PUZZLE_TEMPLATE_NAMES[templateId % PUZZLE_TEMPLATE_COUNT] ?? 'Puzzle';
  const nextSizeUp = getNextSize(size);

  return (
    <div
      className={`tv-surface relative flex w-full flex-col rounded-3xl border border-white/15 bg-[#0A0D13]/98 text-white shadow-2xl ${
        phase === 'PLAYING'
          ? 'h-[92vh] max-h-[680px] max-w-[1080px] overflow-hidden p-2.5 sm:p-3 lg:p-4'
          : 'max-h-[92vh] max-w-[880px] overflow-y-auto p-3 sm:p-4'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Single hidden reusable SVG scene definition */}
      {phase !== 'START' && (
        <PuzzleSceneDefs templateId={templateId} seed={seed} />
      )}

      {/* START SCREEN — compact landscape layout so all buttons fit on 16:9 TVs */}
      {phase === 'START' && (
        <div className="flex flex-col gap-3 text-center sm:gap-3.5">
          {/* Compact Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2.5">
              <BearMarkerSvg className="h-9 w-9 shrink-0 sm:h-10 sm:w-10" />
              <div className="text-left">
                <h2 className="font-display text-2xl font-semibold leading-tight tracking-tight text-white sm:text-3xl">
                  Puzzle Pals
                </h2>
                <p className="text-[11px] text-white/65 sm:text-xs">
                  D-pad to pick a piece or slot · OK to place
                </p>
              </div>
              <BunnyMarkerSvg className="h-9 w-9 shrink-0 sm:h-10 sm:w-10" />
            </div>

            <div className="flex items-center gap-2 text-xs text-white/75 tabular-nums sm:text-sm">
              <span>
                Completed:{' '}
                <strong className="text-white">{storeState.completedCount}</strong>
              </span>
              <span aria-hidden="true" className="text-white/35">
                ·
              </span>
              <span>
                Best:{' '}
                <strong className="text-white">
                  {storeState.largestSize > 0
                    ? `${storeState.largestSize}×${storeState.largestSize}`
                    : '—'}
                </strong>
              </span>
            </div>
          </div>

          {/* 2-Column Setup Body */}
          <div className="grid w-full grid-cols-1 items-start gap-3 sm:grid-cols-2 sm:gap-4">
            {/* Left: Puzzle Size Selector */}
            <div className="flex flex-col gap-2">
              <p className="text-left text-xs font-medium text-white/65">
                Choose puzzle size
              </p>
              <div className="grid grid-cols-2 gap-2">
                {SIZE_OPTIONS.map((opt, idx) => {
                  const optRow: StartRow = idx < 2 ? 0 : 1;
                  const optCol = idx % 2;
                  const isSelected = selectedSize === opt.size;
                  const isFocused = startRow === optRow && startCol === optCol;
                  return (
                    <button
                      key={opt.size}
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        selectedSizeRef.current = opt.size;
                        startRowRef.current = optRow;
                        startColRef.current = optCol;
                        setSelectedSize(opt.size);
                        setStartRow(optRow);
                        setStartCol(optCol);
                        persistPreferences(opt.size, selectedModeRef.current);
                      }}
                      className={`flex min-h-[54px] flex-col items-center justify-center rounded-2xl border px-3 py-1.5 transition-transform focus:outline-none ${
                        isFocused
                          ? isSelected
                            ? 'scale-[1.03] border-sky-300 bg-amber-400/25 text-white ring-2 ring-sky-300/85'
                            : 'scale-[1.03] border-sky-300 bg-sky-500/25 text-white ring-2 ring-sky-300/85'
                          : isSelected
                          ? 'border-amber-300/80 bg-amber-400/20 text-white'
                          : 'border-white/15 bg-white/[0.06] text-white/80 hover:bg-white/12'
                      }`}
                    >
                      <span className="text-sm font-semibold sm:text-base">
                        {opt.label}
                      </span>
                      <span className="text-xs text-white/70 tabular-nums">
                        {opt.size}×{opt.size} ({opt.pieces})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Mode, Settings, Sticker Shelf */}
            <div className="flex flex-col gap-2.5">
              {/* Mode Toggle: 2P Co-op (default) / Solo */}
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/12 bg-white/[0.04] p-1">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    selectedModeRef.current = 'coop';
                    startRowRef.current = 0;
                    startColRef.current = 2;
                    setSelectedMode('coop');
                    setStartRow(0);
                    setStartCol(2);
                    persistPreferences(selectedSizeRef.current, 'coop');
                  }}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors sm:text-sm ${
                    startRow === 0 && startCol === 2
                      ? selectedMode === 'coop'
                        ? 'border-sky-300 bg-sky-500/30 text-white ring-2 ring-sky-300/85'
                        : 'border-sky-300 bg-sky-500/20 text-white ring-2 ring-sky-300/85'
                      : selectedMode === 'coop'
                      ? 'border-white/30 bg-white/15 text-white'
                      : 'border-transparent text-white/65 hover:text-white'
                  }`}
                >
                  <BearMarkerSvg className="h-4 w-4 sm:h-5 sm:w-5" />
                  <BunnyMarkerSvg className="h-4 w-4 sm:h-5 sm:w-5" />
                  <span>2P Co-op</span>
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    selectedModeRef.current = 'solo';
                    startRowRef.current = 0;
                    startColRef.current = 3;
                    setSelectedMode('solo');
                    setStartRow(0);
                    setStartCol(3);
                    persistPreferences(selectedSizeRef.current, 'solo');
                  }}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors sm:text-sm ${
                    startRow === 0 && startCol === 3
                      ? selectedMode === 'solo'
                        ? 'border-sky-300 bg-sky-500/30 text-white ring-2 ring-sky-300/85'
                        : 'border-sky-300 bg-sky-500/20 text-white ring-2 ring-sky-300/85'
                      : selectedMode === 'solo'
                      ? 'border-white/30 bg-white/15 text-white'
                      : 'border-transparent text-white/65 hover:text-white'
                  }`}
                >
                  <BearMarkerSvg className="h-4 w-4 sm:h-5 sm:w-5" />
                  <span>Solo</span>
                </button>
              </div>

              {/* Game Settings Toggles */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    startRowRef.current = 1;
                    startColRef.current = 2;
                    setStartRow(1);
                    setStartCol(2);
                    toggleBoardBackground();
                  }}
                  className={`flex min-h-[40px] items-center justify-between gap-2 rounded-xl border px-3 text-xs font-semibold transition-transform ${
                    startRow === 1 && startCol === 2
                      ? 'scale-[1.03] border-sky-300 bg-sky-500/25 text-white ring-2 ring-sky-300/85'
                      : showBoardBackground
                      ? 'border-emerald-300/50 bg-emerald-500/15 text-emerald-100'
                      : 'border-white/15 bg-white/[0.06] text-white/80 hover:bg-white/12'
                  }`}
                >
                  <span className="truncate">Board BG</span>
                  <span className={showBoardBackground ? 'text-emerald-200' : 'text-white/55'}>
                    {showBoardBackground ? 'On' : 'Off'}
                  </span>
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => {
                    startRowRef.current = 1;
                    startColRef.current = 3;
                    setStartRow(1);
                    setStartCol(3);
                    toggleTrayPreview();
                  }}
                  className={`flex min-h-[40px] items-center justify-between gap-2 rounded-xl border px-3 text-xs font-semibold transition-transform ${
                    startRow === 1 && startCol === 3
                      ? 'scale-[1.03] border-sky-300 bg-sky-500/25 text-white ring-2 ring-sky-300/85'
                      : showTrayPreview
                      ? 'border-amber-300/55 bg-amber-400/15 text-amber-100'
                      : 'border-white/15 bg-white/[0.06] text-white/80 hover:bg-white/12'
                  }`}
                >
                  <span className="truncate">Tray Preview</span>
                  <span className={showTrayPreview ? 'text-amber-200' : 'text-white/55'}>
                    {showTrayPreview ? 'On' : 'Off'}
                  </span>
                </button>
              </div>

              {/* Compact Sticker Shelf Preview */}
              <div className="rounded-2xl border border-white/10 bg-[#121826]/70 px-3 py-2">
                <p className="mb-1.5 text-[11px] text-white/60">Sticker Shelf</p>
                <StickerShelfPreview unlockedIds={storeState.unlockedStickers} compact />
              </div>
            </div>
          </div>

          {/* Primary Actions — always visible */}
          <div className="flex shrink-0 flex-wrap items-center justify-center gap-2.5 border-t border-white/10 pt-2.5 sm:gap-3">
            {startActions.map((act, idx) => {
              const isFocused = startRow === 2 && startCol === idx;
              const label =
                act === 'continue'
                  ? `Continue (${storeState.savedRun?.size}×${storeState.savedRun?.size})`
                  : act === 'new'
                  ? 'New Game'
                  : 'Back';
              return (
                <button
                  key={act}
                  type="button"
                  tabIndex={-1}
                  onFocus={() => {
                    startRowRef.current = 2;
                    startColRef.current = idx;
                    setStartRow(2);
                    setStartCol(idx);
                  }}
                  onClick={() => {
                    if (act === 'continue') continueSavedPuzzle();
                    else if (act === 'new') startNewPuzzle(selectedSize, selectedMode);
                    else exitToArcade();
                  }}
                  className={`min-h-[44px] whitespace-nowrap rounded-2xl border px-6 text-sm font-semibold transition-transform focus:outline-none sm:min-h-[46px] sm:text-base ${
                    isFocused
                      ? act === 'continue'
                        ? 'scale-[1.03] border-sky-300 bg-emerald-500/35 text-white ring-2 ring-sky-300/85'
                        : act === 'new'
                        ? 'scale-[1.03] border-sky-300 bg-amber-400/30 text-white ring-2 ring-sky-300/85'
                        : 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/85'
                      : act === 'continue'
                      ? 'border-emerald-300/40 bg-emerald-500/15 text-emerald-100'
                      : act === 'new'
                      ? 'border-amber-300/40 bg-amber-400/15 text-amber-100'
                      : 'border-white/18 bg-white/[0.07] text-white/85'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ACTIVE PLAY — landscape side-by-side: exact 4:3 board + vertical piece tray */}
      {phase === 'PLAYING' && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 sm:gap-2.5">
          {/* Compact Single-Row HUD */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 pb-1.5 sm:pb-2">
            {/* Turn Markers */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div
                className={`flex items-center gap-1.5 rounded-xl border px-2 py-0.5 text-xs font-semibold sm:px-2.5 sm:py-1 sm:text-sm ${
                  currentTurn === 1
                    ? 'border-amber-300/85 bg-amber-400/20 text-amber-100'
                    : 'border-white/10 bg-white/[0.04] text-white/45'
                }`}
              >
                <BearMarkerSvg className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
                <span>Player 1</span>
              </div>
              {mode === 'coop' && (
                <div
                  className={`flex items-center gap-1.5 rounded-xl border px-2 py-0.5 text-xs font-semibold sm:px-2.5 sm:py-1 sm:text-sm ${
                    currentTurn === 2
                      ? 'border-sky-300/85 bg-sky-400/20 text-sky-100'
                      : 'border-white/10 bg-white/[0.04] text-white/45'
                  }`}
                >
                  <BunnyMarkerSvg className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
                  <span>Player 2</span>
                </div>
              )}
            </div>

            {/* Held Piece Preview & Progress */}
            <div className="flex items-center gap-2 text-xs text-white/80 tabular-nums sm:gap-3 sm:text-sm">
              {heldPieceIdx !== null && (
                <div className="flex items-center gap-1.5 rounded-lg border border-amber-300/60 bg-amber-400/15 px-2 py-0.5 text-amber-100">
                  <div className="aspect-[4/3] h-5 overflow-hidden rounded-sm border border-white/30 sm:h-6">
                    <PuzzleSliceSvg pieceIndex={heldPieceIdx} size={size} />
                  </div>
                  <span className="text-[11px] font-medium sm:text-xs">In hand</span>
                </div>
              )}
              <span>
                {placedCount} / {totalPieces}
              </span>
              <span aria-hidden="true" className="text-white/35">
                ·
              </span>
              <span>Done: {storeState.completedCount}</span>
              <button
                type="button"
                tabIndex={-1}
                onClick={openPause}
                className="min-h-[32px] rounded-xl border border-white/18 bg-white/[0.08] px-3 text-xs font-medium text-white/85 hover:bg-white/15"
              >
                Pause
              </button>
            </div>
          </div>

          {/* Main Horizontal Stage: Exact 4:3 Board (left) + Vertical Piece Tray (right) */}
          <div className="flex min-h-0 flex-1 flex-row items-stretch gap-2.5 sm:gap-3">
            {/* Left: Board Stage + Feedback Line */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center">
              <div className="puzzle-board-stage flex min-h-0 min-w-0 w-full flex-1 items-center justify-center">
                <div className="puzzle-board-frame relative overflow-hidden rounded-2xl border border-white/25 bg-[#121826]">
                  {/* Optional faint full-picture guide */}
                  {showBoardBackground && (
                    <svg
                      viewBox={`0 0 ${PUZZLE_SCENE_W} ${PUZZLE_SCENE_H}`}
                      className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.17]"
                      preserveAspectRatio="xMidYMid meet"
                      aria-hidden="true"
                    >
                      <use href="#puzzle-scene" />
                    </svg>
                  )}

                  {/* Empty & Placed Slot Grid */}
                  <div
                    className={`relative z-10 grid h-full w-full gap-[2px] p-[2px] ${BOARD_GRID_CLASS[size]}`}
                  >
                    {Array.from({ length: totalPieces }, (_, slotIdx) => {
                      const isPlaced = placedSet.has(slotIdx);
                      const isFocused =
                        focusRegion === 'board' && boardCursor === slotIdx;
                      const isSnapping = snapSlotIdx === slotIdx;
                      const isWobbling = wobbleSlotIdx === slotIdx;
                      const isHinting = hintSlotIdx === slotIdx;

                      return (
                        <button
                          key={slotIdx}
                          type="button"
                          tabIndex={-1}
                          aria-label={isPlaced ? `Placed piece ${slotIdx + 1}` : `Empty slot ${slotIdx + 1}`}
                          onClick={() => {
                            boardCursorRef.current = slotIdx;
                            focusRegionRef.current = 'board';
                            setBoardCursor(slotIdx);
                            setFocusRegion('board');
                            if (heldPieceRef.current !== null && !isPlaced) {
                              attemptPlacement(slotIdx);
                            }
                          }}
                          className={`relative overflow-hidden rounded-[4px] border transition-transform focus:outline-none ${
                            isPlaced
                              ? isFocused
                                ? 'border-white ring-2 ring-white/85'
                                : 'border-white/10'
                              : isFocused
                              ? heldPieceIdx !== null
                                ? 'z-20 scale-[1.03] border-amber-300 bg-amber-300/20 ring-2 ring-amber-300'
                                : 'z-20 border-sky-300 bg-sky-300/15 ring-2 ring-sky-300/90'
                              : isHinting
                              ? 'z-10 border-emerald-300 bg-emerald-400/25 animate-puzzle-hint'
                              : 'border-white/15 bg-black/20 hover:bg-white/10'
                          } ${isSnapping ? 'animate-puzzle-snap' : ''} ${
                            isWobbling ? 'animate-puzzle-wobble' : ''
                          }`}
                        >
                          {isPlaced ? (
                            <PuzzleSliceSvg pieceIndex={slotIdx} size={size} />
                          ) : isFocused && heldPieceIdx !== null ? (
                            <div className="h-full w-full opacity-80">
                              <PuzzleSliceSvg pieceIndex={heldPieceIdx} size={size} />
                            </div>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Quiet Transient Feedback Line */}
              <div className="mt-1 flex h-5 shrink-0 items-center justify-center text-xs font-medium text-amber-200 sm:text-sm">
                {feedbackMsg ||
                  (heldPieceIdx !== null
                    ? 'Pick a slot on the board · Back returns piece'
                    : wrongStreak >= HINT_WRONG_THRESHOLD
                    ? 'Tip: watch for the glowing slot!'
                    : activeTemplateName)}
              </div>
            </div>

            {/* Right: Vertical Piece Tray (2 cols; Preview ON = top picture + 4 pieces, OFF = 8 pieces) */}
            <div className="flex w-[212px] shrink-0 flex-col gap-2 overflow-hidden rounded-2xl border border-white/12 bg-[#121826]/90 p-2 lg:w-[252px] lg:p-2.5">
              {/* Tray Header */}
              <div className="flex shrink-0 items-center justify-between gap-1 text-xs text-white/70">
                <span className="truncate">
                  Tray ·{' '}
                  <strong className="text-white tabular-nums">
                    {trayOrder.length}
                  </strong>{' '}
                  left
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-white/60">
                  {safeTrayPage + 1}/{totalPages}
                </span>
              </div>

              {/* Optional Full-Picture Reference Preview (non-focusable, skipped by D-pad) */}
              {showTrayPreview && (
                <div
                  aria-label={`Complete ${activeTemplateName} reference preview`}
                  className="shrink-0 overflow-hidden rounded-xl border border-white/25 bg-[#0A0D13]"
                >
                  <svg
                    viewBox={`0 0 ${PUZZLE_SCENE_W} ${PUZZLE_SCENE_H}`}
                    className="block aspect-[4/3] w-full"
                    preserveAspectRatio="xMidYMid meet"
                    aria-hidden="true"
                  >
                    <use href="#puzzle-scene" />
                  </svg>
                </div>
              )}

              {/* Vertical 2-Column Piece Grid */}
              <div className="flex min-h-0 flex-1 flex-col justify-center">
                <div className="grid grid-cols-2 gap-1.5 lg:gap-2">
                  {pageItems.map((pieceIdx, localIdx) => {
                    const isFocused =
                      focusRegion === 'tray' && trayCursor === localIdx;
                    const isHeld = heldPieceIdx === pieceIdx;
                    return (
                      <button
                        key={pieceIdx}
                        type="button"
                        tabIndex={-1}
                        aria-label={`Puzzle piece ${pieceIdx + 1}`}
                        onClick={() => {
                          trayCursorRef.current = localIdx;
                          focusRegionRef.current = 'tray';
                          setTrayCursor(localIdx);
                          setFocusRegion('tray');
                          pickUpOrSwapTrayPiece(pieceIdx);
                        }}
                        className={`aspect-[4/3] w-full overflow-hidden rounded-lg border transition-transform focus:outline-none ${
                          isHeld
                            ? 'scale-[0.94] border-amber-300 opacity-50 ring-2 ring-amber-300/70'
                            : isFocused
                            ? 'z-10 scale-[1.06] border-white ring-2 ring-sky-300'
                            : 'border-white/25 hover:border-white/60'
                        }`}
                      >
                        <PuzzleSliceSvg pieceIndex={pieceIdx} size={size} />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact Bottom Page Controls */}
              <div className="grid shrink-0 grid-cols-2 gap-1.5">
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={safeTrayPage <= 0}
                  onClick={() => changeTrayPage(-1)}
                  className="min-h-[28px] rounded-lg border border-white/15 bg-white/[0.06] px-2 text-xs font-medium text-white/85 disabled:opacity-35"
                >
                  Up / Prev
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={safeTrayPage >= totalPages - 1}
                  onClick={() => changeTrayPage(1)}
                  className="min-h-[28px] rounded-lg border border-white/15 bg-white/[0.06] px-2 text-xs font-medium text-white/85 disabled:opacity-35"
                >
                  Down / Next
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* COMPLETE CELEBRATION */}
      {phase === 'COMPLETE' && (
        <div className="relative flex flex-col items-center gap-3 py-1 text-center sm:gap-3.5 sm:py-2">
          {/* Brief compositor-only CSS star burst */}
          {showCelebrationBurst && (
            <div
              className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden"
              aria-hidden="true"
            >
              <StarSparkSvg className="animate-maketen-spark-a absolute h-7 w-7 text-amber-300" />
              <StarSparkSvg className="animate-maketen-spark-b absolute h-7 w-7 text-sky-300" />
              <StarSparkSvg className="animate-maketen-spark-c absolute h-6 w-6 text-emerald-300" />
              <StarSparkSvg className="animate-maketen-spark-d absolute h-6 w-6 text-rose-300" />
              <StarSparkSvg className="animate-maketen-spark-e absolute h-5 w-5 text-amber-200" />
              <StarSparkSvg className="animate-maketen-spark-f absolute h-5 w-5 text-violet-300" />
            </div>
          )}

          <div className="flex items-center gap-2.5">
            <BearMarkerSvg className="h-9 w-9" />
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                {mode === 'coop' ? 'Great job, team!' : 'Great job!'}
              </h2>
              <p className="text-xs text-white/70 tabular-nums sm:text-sm">
                {activeTemplateName} · {size}×{size} ({totalPieces} pieces) · Completed:{' '}
                {storeState.completedCount}
              </p>
            </div>
            {mode === 'coop' && <BunnyMarkerSvg className="h-9 w-9" />}
          </div>

          {/* Completed Crisp Artwork — bounded height so action buttons never clip */}
          <div className="aspect-[4/3] max-h-[240px] w-auto max-w-full overflow-hidden rounded-2xl border border-amber-300/60 bg-[#121826] sm:max-h-[300px]">
            <svg
              viewBox={`0 0 ${PUZZLE_SCENE_W} ${PUZZLE_SCENE_H}`}
              className="block h-full w-full"
              preserveAspectRatio="xMidYMid meet"
              aria-label={`Completed ${activeTemplateName} puzzle`}
            >
              <use href="#puzzle-scene" />
            </svg>
          </div>

          {newlyUnlockedSticker && (
            <div className="flex items-center gap-2 text-sm font-medium text-amber-200">
              <PuzzleStickerSvg
                id={newlyUnlockedSticker as Parameters<typeof PuzzleStickerSvg>[0]['id']}
                className="h-7 w-7"
              />
              <span>New sticker unlocked!</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
            {completeActions.map((act, idx) => {
              const isFocused = completeFocusIdx === idx;
              const label =
                act === 'next'
                  ? 'Next picture (same size)'
                  : act === 'size-up' && nextSizeUp
                  ? `Size up (${nextSizeUp}×${nextSizeUp})`
                  : 'Arcade Menu';
              return (
                <button
                  key={act}
                  type="button"
                  tabIndex={-1}
                  onFocus={() => {
                    completeFocusRef.current = idx;
                    setCompleteFocusIdx(idx);
                  }}
                  onClick={() => {
                    if (act === 'next') startNewPuzzle(size, mode);
                    else if (act === 'size-up' && nextSizeUp) startNewPuzzle(nextSizeUp, mode);
                    else exitToArcade();
                  }}
                  className={`min-h-[48px] whitespace-nowrap rounded-2xl border px-5 text-sm font-semibold transition-transform focus:outline-none sm:text-base ${
                    isFocused
                      ? act === 'next'
                        ? 'scale-[1.03] border-sky-300 bg-emerald-500/35 text-white ring-2 ring-sky-300/85'
                        : act === 'size-up'
                        ? 'scale-[1.03] border-sky-300 bg-amber-400/30 text-white ring-2 ring-sky-300/85'
                        : 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/85'
                      : act === 'next'
                      ? 'border-emerald-300/40 bg-emerald-500/15 text-emerald-100'
                      : act === 'size-up'
                      ? 'border-amber-300/40 bg-amber-400/15 text-amber-100'
                      : 'border-white/18 bg-white/[0.07] text-white/85'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* PAUSE OVERLAY (with mid-game Board Background & Tray Preview toggles) */}
      {isPaused && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Puzzle Pals paused"
          className="absolute inset-0 z-30 flex items-center justify-center rounded-3xl bg-[#050608]/85 p-4"
          onClick={(e) => {
            e.stopPropagation();
          }}
        >
          <div className="flex max-h-full w-full max-w-[360px] flex-col items-center gap-2.5 overflow-y-auto rounded-3xl border border-white/20 bg-[#0A0D13]/98 px-5 py-4 text-center text-white shadow-2xl">
            <div>
              <h3 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Paused
              </h3>
              <p className="mt-1 text-xs text-white/60 sm:text-sm">
                Puzzle Pals · Back to continue
              </p>
            </div>

            <div className="w-full rounded-2xl border border-white/12 bg-white/[0.04] px-3 py-2">
              <p className="mb-1.5 text-xs text-white/65 tabular-nums">
                Completed: <strong className="text-white">{storeState.completedCount}</strong> ·
                Stickers
              </p>
              <StickerShelfPreview unlockedIds={storeState.unlockedStickers} compact />
            </div>

            <div className="flex w-full flex-col gap-2">
              {PAUSE_ITEM_ORDER.map((itemId, idx) => {
                const isFocused = pauseFocus === idx;
                const isToggle = itemId === 'toggle-bg' || itemId === 'toggle-preview';
                const isContinue = itemId === 'continue';
                const isSaveExit = itemId === 'save-exit';
                const toggleOn =
                  itemId === 'toggle-bg' ? showBoardBackground : showTrayPreview;

                const label =
                  itemId === 'toggle-bg'
                    ? 'Board Background'
                    : itemId === 'toggle-preview'
                    ? 'Tray Preview'
                    : itemId === 'continue'
                    ? 'Continue'
                    : itemId === 'save-exit'
                    ? 'Save & Exit'
                    : 'Exit';

                return (
                  <button
                    key={itemId}
                    type="button"
                    tabIndex={-1}
                    onFocus={() => {
                      pauseFocusRef.current = idx;
                      setPauseFocus(idx);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePauseSelect(itemId);
                    }}
                    className={`flex min-h-[44px] w-full items-center rounded-2xl border px-5 text-sm font-semibold transition-transform focus:outline-none sm:text-base ${
                      isToggle ? 'justify-between' : 'justify-center'
                    } ${
                      isFocused
                        ? isContinue
                          ? 'scale-[1.03] border-sky-300 bg-emerald-500/30 text-white ring-2 ring-sky-300/85'
                          : isSaveExit
                          ? 'scale-[1.03] border-sky-300 bg-amber-400/25 text-white ring-2 ring-sky-300/85'
                          : 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/85'
                        : isContinue
                        ? 'border-emerald-300/40 bg-emerald-500/15 text-emerald-100'
                        : isSaveExit
                        ? 'border-amber-300/35 bg-amber-400/10 text-amber-100'
                        : isToggle && toggleOn
                        ? 'border-amber-300/40 bg-amber-400/12 text-amber-100'
                        : 'border-white/18 bg-white/[0.07] text-white/85'
                    }`}
                  >
                    <span>{label}</span>
                    {isToggle && (
                      <span className={toggleOn ? 'text-emerald-200' : 'text-white/55'}>
                        {toggleOn ? 'On' : 'Off'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

PuzzlePalsOverlay.displayName = 'PuzzlePalsOverlay';
