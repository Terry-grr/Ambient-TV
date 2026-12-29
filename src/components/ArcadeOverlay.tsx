import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ArcadeGameId,
  deleteArcadePlayer,
  getArcadePlayerSummaries,
} from '../utils/arcadeScores';
import { startGamepadDpadListener } from '../utils/gamepadDpad';
import type { BlockBreakerHandle } from './BlockBreakerOverlay';
import type { SnakeArcadeHandle, SnakeDirection } from './SnakeArcadeOverlay';
import type { EmojiMatchHandle } from './EmojiMatchOverlay';
import type { MakeTenHandle } from './MakeTenOverlay';
import type { MemoryMatchHandle } from './MemoryMatchOverlay';
import type { SoarArcadeHandle } from './SoarArcadeOverlay';
import type { Soar2ArcadeHandle } from './Soar2ArcadeOverlay';
import type { TreasureHuntHandle } from './TreasureHuntOverlay';
import type { DotsAndBoxesHandle } from './DotsAndBoxesOverlay';
import type { NumberHopHandle } from './NumberHopOverlay';
import type { PuzzlePalsHandle } from './PuzzlePalsOverlay';

const LazySnakeArcadeOverlay = React.lazy(() =>
  import('./SnakeArcadeOverlay').then((m) => ({ default: m.SnakeArcadeOverlay }))
);
const LazyBlockBreakerOverlay = React.lazy(() =>
  import('./BlockBreakerOverlay').then((m) => ({ default: m.BlockBreakerOverlay }))
);
const LazySoarArcadeOverlay = React.lazy(() =>
  import('./SoarArcadeOverlay').then((m) => ({ default: m.SoarArcadeOverlay }))
);
const LazySoar2ArcadeOverlay = React.lazy(() =>
  import('./Soar2ArcadeOverlay').then((m) => ({ default: m.Soar2ArcadeOverlay }))
);
const LazyEmojiMatchOverlay = React.lazy(() =>
  import('./EmojiMatchOverlay').then((m) => ({ default: m.EmojiMatchOverlay }))
);
const LazyMakeTenOverlay = React.lazy(() =>
  import('./MakeTenOverlay').then((m) => ({ default: m.MakeTenOverlay }))
);
const LazyMemoryMatchOverlay = React.lazy(() =>
  import('./MemoryMatchOverlay').then((m) => ({ default: m.MemoryMatchOverlay }))
);
const LazyTreasureHuntOverlay = React.lazy(() =>
  import('./TreasureHuntOverlay').then((m) => ({ default: m.TreasureHuntOverlay }))
);
const LazyDotsAndBoxesOverlay = React.lazy(() =>
  import('./DotsAndBoxesOverlay').then((m) => ({ default: m.DotsAndBoxesOverlay }))
);
const LazyNumberHopOverlay = React.lazy(() =>
  import('./NumberHopOverlay').then((m) => ({ default: m.NumberHopOverlay }))
);
const LazyPuzzlePalsOverlay = React.lazy(() =>
  import('./PuzzlePalsOverlay').then((m) => ({ default: m.PuzzlePalsOverlay }))
);

const NumberHopTileFrogSvg: React.FC = () => (
  <svg viewBox="0 0 48 48" className="h-4 w-4 shrink-0" aria-hidden="true">
    <circle cx="15" cy="14" r="6" fill="#4FB376" />
    <circle cx="33" cy="14" r="6" fill="#4FB376" />
    <circle cx="15" cy="14" r="3.2" fill="#F8FAFC" />
    <circle cx="33" cy="14" r="3.2" fill="#F8FAFC" />
    <circle cx="15.6" cy="14.4" r="1.7" fill="#0E2019" />
    <circle cx="32.4" cy="14.4" r="1.7" fill="#0E2019" />
    <ellipse cx="24" cy="27" rx="16" ry="13" fill="#4FB376" />
    <ellipse cx="24" cy="31" rx="10" ry="6.5" fill="#A9E5B8" />
    <path
      d="M16 28.5 Q24 34 32 28.5"
      fill="none"
      stroke="#0E2019"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
  </svg>
);

const PuzzlePalsTileSvg: React.FC = () => (
  <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
    <path
      d="M7 11a2 2 0 0 1 2-2h5.2a3.3 3.3 0 1 1 6.6 0H26a2 2 0 0 1 2 2v5.2a3.3 3.3 0 1 1 0 6.6V28a2 2 0 0 1-2 2h-5.2a3.3 3.3 0 1 0-6.6 0H9a2 2 0 0 1-2-2v-5.2a3.3 3.3 0 1 0 0-6.6V11z"
      fill="#F59E0B"
    />
    <circle cx="17.5" cy="18.5" r="2.6" fill="#38BDF8" />
  </svg>
);

const ArcadeGameTileIcon: React.FC<{ id: ArcadeGameId }> = ({ id }) => {
  switch (id) {
    case 'snake-one':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <path
            d="M8 26h14a5 5 0 0 0 0-10H14a5 5 0 0 1 0-10h9"
            fill="none"
            stroke="#4ADE80"
            strokeWidth="5.2"
            strokeLinecap="round"
          />
          <circle cx="24" cy="6" r="1.4" fill="#0F172A" />
          <circle cx="29" cy="26" r="3.4" fill="#F87171" />
        </svg>
      );
    case 'snake':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <path
            d="M7 25h9V14h10V8"
            fill="none"
            stroke="#38BDF8"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="26" cy="8" r="1.5" fill="#0F172A" />
          <circle cx="27" cy="25" r="3.8" fill="#FACC15" />
        </svg>
      );
    case 'block-breaker':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <rect x="4" y="6" width="8.5" height="5" rx="1.2" fill="#F87171" />
          <rect x="13.75" y="6" width="8.5" height="5" rx="1.2" fill="#FBBF24" />
          <rect x="23.5" y="6" width="8.5" height="5" rx="1.2" fill="#34D399" />
          <rect x="8.5" y="12.5" width="9" height="5" rx="1.2" fill="#60A5FA" />
          <rect x="18.75" y="12.5" width="9" height="5" rx="1.2" fill="#A78BFA" />
          <circle cx="20" cy="22.5" r="2.6" fill="#F8FAFC" />
          <rect x="10" y="28" width="16" height="4" rx="2" fill="#38BDF8" />
        </svg>
      );
    case 'soar':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <circle cx="18" cy="18" r="12.5" fill="none" stroke="#38BDF8" strokeWidth="2.4" opacity="0.45" />
          <path
            d="M6 21 Q12 10 18 19 Q24 10 30 21"
            fill="none"
            stroke="#F8FAFC"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="18" cy="22" r="2" fill="#FACC15" />
        </svg>
      );
    case 'soar2':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <circle cx="18" cy="18" r="13.5" fill="none" stroke="#818CF8" strokeWidth="2.2" />
          <circle cx="18" cy="18" r="8.2" fill="none" stroke="#38BDF8" strokeWidth="1.8" opacity="0.7" />
          <path
            d="M8.5 23.5 Q13.5 14 18 21.5 Q22.5 14 27.5 23.5"
            fill="none"
            stroke="#FDE047"
            strokeWidth="3.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'emoji-match':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <circle cx="12.5" cy="15.5" r="8" fill="#FACC15" />
          <circle cx="10" cy="14" r="1.2" fill="#1E293B" />
          <circle cx="15" cy="14" r="1.2" fill="#1E293B" />
          <path d="M9.5 18 Q12.5 20.5 15.5 18" fill="none" stroke="#1E293B" strokeWidth="1.3" strokeLinecap="round" />
          <circle cx="23.5" cy="21" r="8" fill="#FB7185" />
          <circle cx="21" cy="19.5" r="1.2" fill="#1E293B" />
          <circle cx="26" cy="19.5" r="1.2" fill="#1E293B" />
          <path d="M20.5 23.5 Q23.5 26 26.5 23.5" fill="none" stroke="#1E293B" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case 'math_make10':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <rect x="4" y="6" width="28" height="24" rx="6" fill="#10B981" />
          <text
            x="18"
            y="23.5"
            textAnchor="middle"
            fill="#F8FAFC"
            fontSize="16"
            fontWeight="700"
          >
            10
          </text>
        </svg>
      );
    case 'memory_match':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <rect x="5" y="7" width="14" height="19" rx="3" fill="#6366F1" />
          <rect x="16" y="10" width="15" height="20" rx="3" fill="#F8FAFC" />
          <path
            d="M23.5 14.5l1.5 3.1 3.4.5-2.5 2.4.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.4 3.4-.5z"
            fill="#F59E0B"
          />
        </svg>
      );
    case 'treasure_hunt':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <path d="M6 16 Q6 9 18 9 Q30 9 30 16 Z" fill="#B45309" />
          <rect x="6" y="16" width="24" height="13" rx="2.5" fill="#92400E" />
          <rect x="6" y="15.2" width="24" height="3.2" fill="#FBBF24" />
          <rect x="15" y="14" width="6" height="8" rx="1.2" fill="#FDE047" />
          <circle cx="18" cy="18" r="1.2" fill="#78350F" />
        </svg>
      );
    case 'dots_and_boxes':
      return (
        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0" aria-hidden="true">
          <rect x="9" y="9" width="18" height="18" fill="#38BDF8" opacity="0.35" />
          <line x1="9" y1="9" x2="27" y2="9" stroke="#38BDF8" strokeWidth="3" />
          <line x1="9" y1="9" x2="9" y2="27" stroke="#38BDF8" strokeWidth="3" />
          <line x1="27" y1="9" x2="27" y2="27" stroke="#F87171" strokeWidth="3" />
          <line x1="9" y1="27" x2="27" y2="27" stroke="#F87171" strokeWidth="3" />
          <circle cx="9" cy="9" r="3.2" fill="#F8FAFC" />
          <circle cx="27" cy="9" r="3.2" fill="#F8FAFC" />
          <circle cx="9" cy="27" r="3.2" fill="#F8FAFC" />
          <circle cx="27" cy="27" r="3.2" fill="#F8FAFC" />
        </svg>
      );
    case 'number_hop':
      return <NumberHopTileFrogSvg />;
    case 'puzzle_pals':
    default:
      return <PuzzlePalsTileSvg />;
  }
};

const GAME_LOADING_FALLBACK = (
  <div className="tv-surface flex w-full max-w-[360px] flex-col items-center justify-center rounded-3xl border border-white/15 bg-[#0A0D13]/95 px-6 py-8 text-center text-sm font-medium text-white/80 shadow-2xl">
    Loading game…
  </div>
);

export interface ArcadeOverlayHandle {
  handleDirection: (dir: SnakeDirection, options?: { isRepeat?: boolean }) => void;
  handleConfirm: () => void;
  handleBack: () => void;
  handleHome?: () => boolean;
}

interface ArcadeOverlayProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ArcadeGameDefinition {
  id: ArcadeGameId;
  title: string;
}

// Extensible game registry — future mini-games plug in here
const ARCADE_GAMES: ArcadeGameDefinition[] = [
  { id: 'snake-one', title: 'Snake One' },
  { id: 'snake', title: 'Snake Two' },
  { id: 'block-breaker', title: 'Block Breaker' },
  { id: 'soar', title: 'Soar' },
  { id: 'soar2', title: 'Soar 2' },
  { id: 'emoji-match', title: 'Emoji Match' },
  { id: 'math_make10', title: 'Make 10' },
  { id: 'memory_match', title: 'Memory Match' },
  { id: 'treasure_hunt', title: 'Treasure Hunt' },
  { id: 'dots_and_boxes', title: 'Dots and Boxes' },
  { id: 'number_hop', title: 'Number Hop' },
  { id: 'puzzle_pals', title: 'Puzzle Pals' },
];

const ARCADE_GRID_COLS = 3;

export const ArcadeOverlay = forwardRef<
  ArcadeOverlayHandle,
  ArcadeOverlayProps
>(({ isOpen, onClose }, ref) => {
  const [activeGame, setActiveGame] = useState<ArcadeGameId | null>(null);
  const [menuMode, setMenuMode] = useState<'GAMES' | 'EDIT_PLAYERS'>('GAMES');
  const [focusedRow, setFocusedRow] = useState<number>(0); // 0..games.length-1 = game buttons, games.length = Back, games.length+1 = Edit Players
  const [players, setPlayers] = useState<{ name: string; scoreCount: number }[]>(
    () => getArcadePlayerSummaries()
  );
  const [editFocus, setEditFocus] = useState<number>(0); // 0..players.length-1 = player rows, players.length = Back
  const [confirmDeleteName, setConfirmDeleteName] = useState<string | null>(null);
  const [confirmFocus, setConfirmFocus] = useState<0 | 1>(0); // 0 = Cancel (safe default), 1 = Delete

  const snakeRef = useRef<SnakeArcadeHandle | null>(null);
  const blockBreakerRef = useRef<BlockBreakerHandle | null>(null);
  const soarRef = useRef<SoarArcadeHandle | null>(null);
  const soar2Ref = useRef<Soar2ArcadeHandle | null>(null);
  const emojiMatchRef = useRef<EmojiMatchHandle | null>(null);
  const makeTenRef = useRef<MakeTenHandle | null>(null);
  const memoryMatchRef = useRef<MemoryMatchHandle | null>(null);
  const treasureHuntRef = useRef<TreasureHuntHandle | null>(null);
  const dotsAndBoxesRef = useRef<DotsAndBoxesHandle | null>(null);
  const numberHopRef = useRef<NumberHopHandle | null>(null);
  const puzzlePalsRef = useRef<PuzzlePalsHandle | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const playerRowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeGameRef = useRef<ArcadeGameId | null>(activeGame);
  activeGameRef.current = activeGame;
  const menuModeRef = useRef<'GAMES' | 'EDIT_PLAYERS'>(menuMode);
  menuModeRef.current = menuMode;
  const focusedRowRef = useRef<number>(focusedRow);
  focusedRowRef.current = focusedRow;
  const playersRef = useRef(players);
  playersRef.current = players;
  const editFocusRef = useRef<number>(editFocus);
  editFocusRef.current = editFocus;
  const confirmDeleteNameRef = useRef<string | null>(confirmDeleteName);
  confirmDeleteNameRef.current = confirmDeleteName;
  const confirmFocusRef = useRef<0 | 1>(confirmFocus);
  confirmFocusRef.current = confirmFocus;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || activeGame !== null || menuMode !== 'GAMES') return;
    const el = rowRefs.current[focusedRow];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, activeGame, menuMode, focusedRow]);

  useEffect(() => {
    if (!isOpen || activeGame !== null || menuMode !== 'EDIT_PLAYERS' || confirmDeleteName !== null) return;
    const el = playerRowRefs.current[editFocus];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, activeGame, menuMode, editFocus, confirmDeleteName]);

  const refreshPlayers = useCallback(() => {
    setPlayers(getArcadePlayerSummaries());
  }, []);

  const openEditPlayers = useCallback(() => {
    const list = getArcadePlayerSummaries();
    setPlayers(list);
    playersRef.current = list;
    setConfirmDeleteName(null);
    confirmDeleteNameRef.current = null;
    setConfirmFocus(0);
    confirmFocusRef.current = 0;
    const nextIdx = list.length > 0 ? 0 : 0;
    setEditFocus(nextIdx);
    editFocusRef.current = nextIdx;
    setMenuMode('EDIT_PLAYERS');
  }, []);

  const closeEditPlayers = useCallback(() => {
    setConfirmDeleteName(null);
    confirmDeleteNameRef.current = null;
    setMenuMode('GAMES');
    const editBtnIdx = ARCADE_GAMES.length + 1;
    setFocusedRow(editBtnIdx);
    focusedRowRef.current = editBtnIdx;
  }, []);

  const requestDeletePlayer = useCallback((name: string) => {
    setConfirmDeleteName(name);
    confirmDeleteNameRef.current = name;
    setConfirmFocus(0);
    confirmFocusRef.current = 0;
  }, []);

  const confirmDeletePlayer = useCallback(async () => {
    const target = confirmDeleteNameRef.current;
    if (!target) return;
    deleteArcadePlayer(target);
    try {
      const { deletePlayerAvatar, deleteTreasureHuntSave } = await import(
        '../utils/treasureMaze'
      );
      deleteTreasureHuntSave(target);
      deletePlayerAvatar(target);
    } catch {
      // Ignore cleanup errors if chunk fails to load
    }
    const nextList = getArcadePlayerSummaries();
    setPlayers(nextList);
    playersRef.current = nextList;
    setConfirmDeleteName(null);
    confirmDeleteNameRef.current = null;
    setConfirmFocus(0);
    confirmFocusRef.current = 0;
    setEditFocus((prev) => {
      const clamped =
        nextList.length === 0 ? 0 : Math.min(prev, nextList.length - 1);
      editFocusRef.current = clamped;
      return clamped;
    });
  }, []);

  useEffect(() => {
    try {
      window.AmbientHomeGuard?.setGameModalActive?.(Boolean(isOpen));
    } catch {
      // Ignore native bridge call errors
    }
    if (!isOpen) {
      setActiveGame(null);
      setMenuMode('GAMES');
      setConfirmDeleteName(null);
      return;
    }
    refreshPlayers();
    setActiveGame(null);
    setMenuMode('GAMES');
    setConfirmDeleteName(null);
    setFocusedRow(0);
    return () => {
      try {
        window.AmbientHomeGuard?.setGameModalActive?.(false);
      } catch {
        // Ignore native bridge call errors
      }
    };
  }, [isOpen, refreshPlayers]);

  useEffect(() => {
    if (!isOpen) return;
    return startGamepadDpadListener();
  }, [isOpen]);

  const handleReturnToArcade = useCallback(() => {
    refreshPlayers();
    setActiveGame(null);
  }, [refreshPlayers]);

  const handleDirection = useCallback(
    (dir: SnakeDirection, options?: { isRepeat?: boolean }) => {
      if (
        activeGameRef.current === 'snake-one' ||
        activeGameRef.current === 'snake'
      ) {
        snakeRef.current?.handleDirection(dir);
        return;
      }
      if (activeGameRef.current === 'block-breaker') {
        blockBreakerRef.current?.handleDirection(dir);
        return;
      }
      if (activeGameRef.current === 'soar') {
        soarRef.current?.handleDirection(dir);
        return;
      }
      if (activeGameRef.current === 'soar2') {
        soar2Ref.current?.handleDirection(dir);
        return;
      }
      if (activeGameRef.current === 'emoji-match') {
        emojiMatchRef.current?.handleDirection(dir);
        return;
      }
      if (activeGameRef.current === 'math_make10') {
        makeTenRef.current?.handleDirection(dir);
        return;
      }
      if (activeGameRef.current === 'memory_match') {
        memoryMatchRef.current?.handleDirection(dir);
        return;
      }
      if (activeGameRef.current === 'treasure_hunt') {
        treasureHuntRef.current?.handleDirection(dir, options);
        return;
      }
    if (activeGameRef.current === 'dots_and_boxes') {
      dotsAndBoxesRef.current?.handleDirection(dir);
      return;
    }
    if (activeGameRef.current === 'number_hop') {
      numberHopRef.current?.handleDirection(dir);
      return;
    }
    if (activeGameRef.current === 'puzzle_pals') {
      puzzlePalsRef.current?.handleDirection(dir);
      return;
    }
    if (menuModeRef.current === 'EDIT_PLAYERS') {
      if (confirmDeleteNameRef.current !== null) {
        const next: 0 | 1 = confirmFocusRef.current === 0 ? 1 : 0;
        confirmFocusRef.current = next;
        setConfirmFocus(next);
        return;
      }
      const maxIdx = playersRef.current.length; // Back button sits right after players
      if (dir === 'up') {
        setEditFocus((prev) => {
          const next = Math.max(0, prev - 1);
          editFocusRef.current = next;
          return next;
        });
      } else if (dir === 'down') {
        setEditFocus((prev) => {
          const next = Math.min(maxIdx, prev + 1);
          editFocusRef.current = next;
          return next;
        });
      }
      return;
    }

    const count = ARCADE_GAMES.length;
    const backIdx = count;
    const editIdx = count + 1;
    const lastRowStart =
      count > 0
        ? Math.floor((count - 1) / ARCADE_GRID_COLS) * ARCADE_GRID_COLS
        : 0;
    const cur = focusedRowRef.current;

    if (cur < count) {
      const col = cur % ARCADE_GRID_COLS;
      if (dir === 'left') {
        if (col > 0) {
          const next = cur - 1;
          focusedRowRef.current = next;
          setFocusedRow(next);
        }
      } else if (dir === 'right') {
        if (col < ARCADE_GRID_COLS - 1 && cur + 1 < count) {
          const next = cur + 1;
          focusedRowRef.current = next;
          setFocusedRow(next);
        }
      } else if (dir === 'up') {
        if (cur - ARCADE_GRID_COLS >= 0) {
          const next = cur - ARCADE_GRID_COLS;
          focusedRowRef.current = next;
          setFocusedRow(next);
        }
      } else if (dir === 'down') {
        const nextRowStart =
          Math.floor(cur / ARCADE_GRID_COLS) * ARCADE_GRID_COLS + ARCADE_GRID_COLS;
        if (cur + ARCADE_GRID_COLS < count) {
          const next = cur + ARCADE_GRID_COLS;
          focusedRowRef.current = next;
          setFocusedRow(next);
        } else if (nextRowStart < count) {
          const next = count - 1;
          focusedRowRef.current = next;
          setFocusedRow(next);
        } else {
          const next = col === ARCADE_GRID_COLS - 1 ? editIdx : backIdx;
          focusedRowRef.current = next;
          setFocusedRow(next);
        }
      }
      return;
    }

    if (dir === 'up') {
      const next = cur === editIdx ? Math.max(0, count - 1) : lastRowStart;
      focusedRowRef.current = next;
      setFocusedRow(next);
    } else if (dir === 'left' && cur === editIdx) {
      focusedRowRef.current = backIdx;
      setFocusedRow(backIdx);
    } else if (dir === 'right' && cur === backIdx) {
      focusedRowRef.current = editIdx;
      setFocusedRow(editIdx);
    }
  }, []);

  const handleConfirm = useCallback(() => {
    if (
      activeGameRef.current === 'snake-one' ||
      activeGameRef.current === 'snake'
    ) {
      snakeRef.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'block-breaker') {
      blockBreakerRef.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'soar') {
      soarRef.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'soar2') {
      soar2Ref.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'emoji-match') {
      emojiMatchRef.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'math_make10') {
      makeTenRef.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'memory_match') {
      memoryMatchRef.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'treasure_hunt') {
      treasureHuntRef.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'dots_and_boxes') {
      dotsAndBoxesRef.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'number_hop') {
      numberHopRef.current?.handleConfirm();
      return;
    }
    if (activeGameRef.current === 'puzzle_pals') {
      puzzlePalsRef.current?.handleConfirm();
      return;
    }
    if (menuModeRef.current === 'EDIT_PLAYERS') {
      if (confirmDeleteNameRef.current !== null) {
        if (confirmFocusRef.current === 1) {
          confirmDeletePlayer();
        } else {
          setConfirmDeleteName(null);
          confirmDeleteNameRef.current = null;
        }
        return;
      }
      const idx = editFocusRef.current;
      const list = playersRef.current;
      if (idx >= list.length) {
        closeEditPlayers();
        return;
      }
      const chosen = list[idx];
      if (chosen) {
        requestDeletePlayer(chosen.name);
      }
      return;
    }
    const idx = focusedRowRef.current;
    if (idx === ARCADE_GAMES.length) {
      onCloseRef.current();
      return;
    }
    if (idx === ARCADE_GAMES.length + 1) {
      openEditPlayers();
      return;
    }
    const selected = ARCADE_GAMES[idx];
    if (selected) {
      setActiveGame(selected.id);
    }
  }, [openEditPlayers, closeEditPlayers, requestDeletePlayer, confirmDeletePlayer]);

  const handleBack = useCallback(() => {
    if (
      activeGameRef.current === 'snake-one' ||
      activeGameRef.current === 'snake'
    ) {
      if (snakeRef.current) snakeRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'block-breaker') {
      if (blockBreakerRef.current) blockBreakerRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'soar') {
      if (soarRef.current) soarRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'soar2') {
      if (soar2Ref.current) soar2Ref.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'emoji-match') {
      if (emojiMatchRef.current) emojiMatchRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'math_make10') {
      if (makeTenRef.current) makeTenRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'memory_match') {
      if (memoryMatchRef.current) memoryMatchRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'treasure_hunt') {
      if (treasureHuntRef.current) treasureHuntRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'dots_and_boxes') {
      if (dotsAndBoxesRef.current) dotsAndBoxesRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'number_hop') {
      if (numberHopRef.current) numberHopRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (activeGameRef.current === 'puzzle_pals') {
      if (puzzlePalsRef.current) puzzlePalsRef.current.handleBack();
      else handleReturnToArcade();
      return;
    }
    if (menuModeRef.current === 'EDIT_PLAYERS') {
      if (confirmDeleteNameRef.current !== null) {
        setConfirmDeleteName(null);
        confirmDeleteNameRef.current = null;
        return;
      }
      closeEditPlayers();
      return;
    }
    onCloseRef.current();
  }, [closeEditPlayers, handleReturnToArcade]);

  const handleHome = useCallback((): boolean => {
    if (
      activeGameRef.current === 'snake-one' ||
      activeGameRef.current === 'snake'
    ) {
      return Boolean(snakeRef.current?.handleHome?.());
    }
    if (activeGameRef.current === 'block-breaker') {
      return Boolean(blockBreakerRef.current?.handleHome?.());
    }
    if (activeGameRef.current === 'soar') {
      return Boolean(soarRef.current?.handleHome?.());
    }
    if (activeGameRef.current === 'soar2') {
      return Boolean(soar2Ref.current?.handleHome?.());
    }
    if (activeGameRef.current === 'emoji-match') {
      return Boolean(emojiMatchRef.current?.handleHome?.());
    }
    if (activeGameRef.current === 'math_make10') {
      return Boolean(makeTenRef.current?.handleHome?.());
    }
    if (activeGameRef.current === 'memory_match') {
      return Boolean(memoryMatchRef.current?.handleHome?.());
    }
    if (activeGameRef.current === 'treasure_hunt') {
      return Boolean(treasureHuntRef.current?.handleHome?.());
    }
    if (activeGameRef.current === 'dots_and_boxes') {
      return Boolean(dotsAndBoxesRef.current?.handleHome?.());
    }
    if (activeGameRef.current === 'number_hop') {
      return Boolean(numberHopRef.current?.handleHome?.());
    }
    if (activeGameRef.current === 'puzzle_pals') {
      return Boolean(puzzlePalsRef.current?.handleHome?.());
    }
    return false;
  }, []);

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

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        activeGame === 'snake-one'
          ? 'Snake One mini-game'
          : activeGame === 'snake'
          ? 'Snake Two mini-game'
          : activeGame === 'block-breaker'
          ? 'Block Breaker mini-game'
          : activeGame === 'soar'
          ? 'Soar mini-game'
          : activeGame === 'soar2'
          ? 'Soar 2 mini-game'
          : activeGame === 'emoji-match'
          ? 'Emoji Match mini-game'
          : activeGame === 'math_make10'
          ? 'Make 10 mini-game'
          : activeGame === 'memory_match'
          ? 'Memory Match mini-game'
          : activeGame === 'treasure_hunt'
          ? 'Treasure Hunt mini-game'
          : activeGame === 'dots_and_boxes'
          ? 'Dots and Boxes mini-game'
          : activeGame === 'number_hop'
          ? 'Number Hop mini-game'
          : activeGame === 'puzzle_pals'
          ? 'Puzzle Pals mini-game'
          : 'Arcade'
      }
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/55 p-3 backdrop-blur-xl sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget && activeGame === null) {
          handleBack();
        }
      }}
    >
      {activeGame === 'snake-one' || activeGame === 'snake' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazySnakeArcadeOverlay
            key={activeGame}
            ref={snakeRef}
            variant={activeGame === 'snake-one' ? 'snake-one' : 'snake-two'}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'block-breaker' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyBlockBreakerOverlay
            ref={blockBreakerRef}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'soar' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazySoarArcadeOverlay
            ref={soarRef}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'soar2' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazySoar2ArcadeOverlay
            ref={soar2Ref}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'emoji-match' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyEmojiMatchOverlay
            ref={emojiMatchRef}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'math_make10' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyMakeTenOverlay
            ref={makeTenRef}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'memory_match' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyMemoryMatchOverlay
            ref={memoryMatchRef}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'treasure_hunt' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyTreasureHuntOverlay
            ref={treasureHuntRef}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'dots_and_boxes' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyDotsAndBoxesOverlay
            ref={dotsAndBoxesRef}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'number_hop' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyNumberHopOverlay
            ref={numberHopRef}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : activeGame === 'puzzle_pals' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyPuzzlePalsOverlay
            ref={puzzlePalsRef}
            onBackToArcade={handleReturnToArcade}
          />
        </React.Suspense>
      ) : menuMode === 'EDIT_PLAYERS' ? (
        <div className="tv-surface relative flex max-h-[90vh] w-full max-w-[600px] flex-col gap-3 rounded-3xl border border-white/15 bg-[#0A0D13]/95 p-5 text-white shadow-2xl backdrop-blur-2xl sm:gap-4 sm:p-6">
          <div className="shrink-0">
            <h2 className="font-display text-2xl font-light tracking-tight text-white sm:text-3xl">
              Edit Players
            </h2>
            <p className="mt-1 text-xs text-white/55 sm:text-sm">
              Select a player to remove their name and leaderboard scores.
            </p>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {players.length === 0 ? (
              <p className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-8 text-center text-sm text-white/55">
                No saved players yet.
              </p>
            ) : (
              <ul className="divide-y divide-white/10">
                {players.map((player, idx) => {
                  const isFocused = confirmDeleteName === null && editFocus === idx;
                  return (
                    <li key={player.name} className="py-2">
                      <button
                        ref={(el) => {
                          playerRowRefs.current[idx] = el;
                        }}
                        type="button"
                        tabIndex={-1}
                        onFocus={() => {
                          editFocusRef.current = idx;
                          setEditFocus(idx);
                        }}
                        onClick={() => requestDeletePlayer(player.name)}
                        className={`flex min-h-[48px] w-full items-center justify-between gap-4 rounded-xl border px-4 text-left transition-colors ${
                          isFocused
                            ? 'border-rose-300/80 bg-rose-500/20 text-white ring-2 ring-rose-300/60'
                            : 'border-white/15 bg-white/[0.06] text-white/90 hover:bg-white/12'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="block truncate text-base font-medium">
                            {player.name}
                          </span>
                          <span className="text-xs text-white/50 tabular-nums">
                            {player.scoreCount}{' '}
                            {player.scoreCount === 1 ? 'score' : 'scores'}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 rounded-lg border px-3 py-1 text-xs font-semibold ${
                            isFocused
                              ? 'border-rose-200/80 bg-rose-500/35 text-white'
                              : 'border-rose-400/35 bg-rose-500/12 text-rose-200'
                          }`}
                        >
                          Delete
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex shrink-0 justify-start border-t border-white/12 pt-3">
            <button
              ref={(el) => {
                playerRowRefs.current[players.length] = el;
              }}
              type="button"
              tabIndex={-1}
              onFocus={() => {
                editFocusRef.current = players.length;
                setEditFocus(players.length);
              }}
              onClick={closeEditPlayers}
              className={`min-h-[44px] rounded-xl border px-5 text-sm font-medium transition-colors ${
                confirmDeleteName === null && editFocus === players.length
                  ? 'border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/75'
                  : 'border-white/18 bg-white/8 text-white/80 hover:bg-white/15 hover:text-white'
              }`}
            >
              Back
            </button>
          </div>

          {confirmDeleteName !== null && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Confirm delete ${confirmDeleteName}`}
              className="absolute inset-0 z-20 flex items-center justify-center rounded-3xl bg-[#050608]/88 p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex w-full max-w-[360px] flex-col items-center gap-4 rounded-3xl border border-rose-300/35 bg-[#0A0D13] px-6 py-6 text-center shadow-2xl">
                <div>
                  <p className="font-display text-2xl font-semibold text-white">
                    Delete {confirmDeleteName}?
                  </p>
                  <p className="mt-1.5 text-sm text-white/65">
                    This removes their name and saved leaderboard scores.
                  </p>
                </div>
                <div className="flex w-full items-center gap-3">
                  <button
                    type="button"
                    tabIndex={-1}
                    onFocus={() => {
                      confirmFocusRef.current = 0;
                      setConfirmFocus(0);
                    }}
                    onClick={() => {
                      setConfirmDeleteName(null);
                      confirmDeleteNameRef.current = null;
                    }}
                    className={`min-h-[48px] flex-1 rounded-2xl border px-4 text-base font-semibold transition-transform focus:outline-none ${
                      confirmFocus === 0
                        ? 'scale-[1.03] border-sky-300 bg-white/20 text-white ring-2 ring-sky-300/85'
                        : 'border-white/20 bg-white/[0.07] text-white/85'
                    }`}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    onFocus={() => {
                      confirmFocusRef.current = 1;
                      setConfirmFocus(1);
                    }}
                    onClick={confirmDeletePlayer}
                    className={`min-h-[48px] flex-1 rounded-2xl border px-4 text-base font-semibold transition-transform focus:outline-none ${
                      confirmFocus === 1
                        ? 'scale-[1.03] border-rose-300 bg-rose-500/40 text-white ring-2 ring-rose-300/85'
                        : 'border-rose-400/40 bg-rose-500/15 text-rose-100'
                    }`}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="tv-surface flex max-h-[90vh] w-full max-w-[600px] flex-col gap-3 rounded-3xl border border-white/15 bg-[#0A0D13]/95 p-5 text-white shadow-2xl backdrop-blur-2xl sm:gap-4 sm:p-6">
          <h2 className="shrink-0 font-display text-2xl font-light tracking-tight text-white sm:text-3xl">
            Arcade
          </h2>

          {/* 3-across grid of game launch buttons */}
          <div className="min-h-0 flex-1 overflow-y-auto p-1">
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              {ARCADE_GAMES.map((game, idx) => {
                const isFocused = focusedRow === idx;
                return (
                  <button
                    key={game.id}
                    ref={(el) => {
                      rowRefs.current[idx] = el;
                    }}
                    type="button"
                    tabIndex={-1}
                    onFocus={() => {
                      focusedRowRef.current = idx;
                      setFocusedRow(idx);
                    }}
                    onClick={() => setActiveGame(game.id)}
                    className={`flex min-h-[54px] w-full flex-col items-center justify-center rounded-xl border px-2.5 py-2 text-center text-sm font-medium leading-snug transition-all sm:min-h-[62px] sm:text-[15px] ${
                      isFocused
                        ? 'scale-[1.02] border-white/90 bg-white/20 text-white ring-2 ring-white/55'
                        : 'border-white/18 bg-white/8 text-white/85 hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <ArcadeGameTileIcon id={game.id} />
                      <span>{game.title}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/12 pt-3">
            <button
              ref={(el) => {
                rowRefs.current[ARCADE_GAMES.length] = el;
              }}
              type="button"
              tabIndex={-1}
              onFocus={() => {
                focusedRowRef.current = ARCADE_GAMES.length;
                setFocusedRow(ARCADE_GAMES.length);
              }}
              onClick={() => onCloseRef.current()}
              className={`min-h-[44px] rounded-xl border px-5 text-sm font-medium transition-colors ${
                focusedRow === ARCADE_GAMES.length
                  ? 'border-white/90 bg-white/20 text-white'
                  : 'border-white/18 bg-white/8 text-white/80 hover:bg-white/15 hover:text-white'
              }`}
            >
              Back
            </button>
            <button
              ref={(el) => {
                rowRefs.current[ARCADE_GAMES.length + 1] = el;
              }}
              type="button"
              tabIndex={-1}
              onFocus={() => {
                focusedRowRef.current = ARCADE_GAMES.length + 1;
                setFocusedRow(ARCADE_GAMES.length + 1);
              }}
              onClick={openEditPlayers}
              className={`min-h-[44px] rounded-xl border px-5 text-sm font-medium transition-colors ${
                focusedRow === ARCADE_GAMES.length + 1
                  ? 'border-sky-300 bg-sky-400/20 text-white ring-2 ring-sky-300/70'
                  : 'border-white/18 bg-white/8 text-white/80 hover:bg-white/15 hover:text-white'
              }`}
            >
              Edit Players
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

ArcadeOverlay.displayName = 'ArcadeOverlay';
