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
  ArcadeGameRecord,
  deleteArcadePlayer,
  getArcadeGameRecord,
  getArcadePlayerSummaries,
} from '../utils/arcadeScores';
import type { BlockBreakerHandle } from './BlockBreakerOverlay';
import type { SnakeArcadeHandle, SnakeDirection } from './SnakeArcadeOverlay';
import type { EmojiMatchHandle } from './EmojiMatchOverlay';
import type { MakeTenHandle } from './MakeTenOverlay';
import type { MemoryMatchHandle } from './MemoryMatchOverlay';
import type { SoarArcadeHandle } from './SoarArcadeOverlay';
import type { TreasureHuntHandle } from './TreasureHuntOverlay';
import type { DotsAndBoxesHandle } from './DotsAndBoxesOverlay';

const LazySnakeArcadeOverlay = React.lazy(() =>
  import('./SnakeArcadeOverlay').then((m) => ({ default: m.SnakeArcadeOverlay }))
);
const LazyBlockBreakerOverlay = React.lazy(() =>
  import('./BlockBreakerOverlay').then((m) => ({ default: m.BlockBreakerOverlay }))
);
const LazySoarArcadeOverlay = React.lazy(() =>
  import('./SoarArcadeOverlay').then((m) => ({ default: m.SoarArcadeOverlay }))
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

const GAME_LOADING_FALLBACK = (
  <div className="tv-surface flex w-full max-w-[360px] flex-col items-center justify-center rounded-3xl border border-white/15 bg-[#0A0D13]/95 px-6 py-8 text-center text-sm font-medium text-white/80 shadow-2xl">
    Loading game…
  </div>
);

export interface ArcadeOverlayHandle {
  handleDirection: (dir: SnakeDirection) => void;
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
  { id: 'emoji-match', title: 'Emoji Match' },
  { id: 'math_make10', title: 'Make 10' },
  { id: 'memory_match', title: 'Memory Match' },
  { id: 'treasure_hunt', title: 'Treasure Hunt' },
  { id: 'dots_and_boxes', title: 'Dots and Boxes' },
];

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
  const [records, setRecords] = useState<Record<ArcadeGameId, ArcadeGameRecord>>(
    () => ({
      'snake-one': getArcadeGameRecord('snake-one'),
      snake: getArcadeGameRecord('snake'),
      'block-breaker': getArcadeGameRecord('block-breaker'),
      soar: getArcadeGameRecord('soar'),
      'emoji-match': getArcadeGameRecord('emoji-match'),
      math_make10: getArcadeGameRecord('math_make10'),
      memory_match: getArcadeGameRecord('memory_match'),
      treasure_hunt: getArcadeGameRecord('treasure_hunt'),
      dots_and_boxes: getArcadeGameRecord('dots_and_boxes'),
    })
  );

  const snakeRef = useRef<SnakeArcadeHandle | null>(null);
  const blockBreakerRef = useRef<BlockBreakerHandle | null>(null);
  const soarRef = useRef<SoarArcadeHandle | null>(null);
  const emojiMatchRef = useRef<EmojiMatchHandle | null>(null);
  const makeTenRef = useRef<MakeTenHandle | null>(null);
  const memoryMatchRef = useRef<MemoryMatchHandle | null>(null);
  const treasureHuntRef = useRef<TreasureHuntHandle | null>(null);
  const dotsAndBoxesRef = useRef<DotsAndBoxesHandle | null>(null);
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

  const refreshRecords = useCallback(() => {
    setRecords({
      'snake-one': getArcadeGameRecord('snake-one'),
      snake: getArcadeGameRecord('snake'),
      'block-breaker': getArcadeGameRecord('block-breaker'),
      soar: getArcadeGameRecord('soar'),
      'emoji-match': getArcadeGameRecord('emoji-match'),
      math_make10: getArcadeGameRecord('math_make10'),
      memory_match: getArcadeGameRecord('memory_match'),
      treasure_hunt: getArcadeGameRecord('treasure_hunt'),
      dots_and_boxes: getArcadeGameRecord('dots_and_boxes'),
    });
  }, []);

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
    refreshRecords();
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
  }, [refreshRecords]);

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
    refreshRecords();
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
  }, [isOpen, refreshRecords, refreshPlayers]);

  const handleReturnToArcade = useCallback(() => {
    refreshRecords();
    refreshPlayers();
    setActiveGame(null);
  }, [refreshRecords, refreshPlayers]);

  const handleDirection = useCallback((dir: SnakeDirection) => {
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
      treasureHuntRef.current?.handleDirection(dir);
      return;
    }
    if (activeGameRef.current === 'dots_and_boxes') {
      dotsAndBoxesRef.current?.handleDirection(dir);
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

    const backIdx = ARCADE_GAMES.length;
    const editIdx = ARCADE_GAMES.length + 1;
    const cur = focusedRowRef.current;
    if (dir === 'up') {
      const next = cur >= backIdx ? ARCADE_GAMES.length - 1 : Math.max(0, cur - 1);
      focusedRowRef.current = next;
      setFocusedRow(next);
    } else if (dir === 'down') {
      const next = cur < ARCADE_GAMES.length - 1 ? cur + 1 : backIdx;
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
            onScoreSaved={(updated) =>
              setRecords((prev) => ({ ...prev, [activeGame]: updated }))
            }
          />
        </React.Suspense>
      ) : activeGame === 'block-breaker' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyBlockBreakerOverlay
            ref={blockBreakerRef}
            onBackToArcade={handleReturnToArcade}
            onScoreSaved={(updated) =>
              setRecords((prev) => ({ ...prev, 'block-breaker': updated }))
            }
          />
        </React.Suspense>
      ) : activeGame === 'soar' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazySoarArcadeOverlay
            ref={soarRef}
            onBackToArcade={handleReturnToArcade}
            onScoreSaved={(updated) =>
              setRecords((prev) => ({ ...prev, soar: updated }))
            }
          />
        </React.Suspense>
      ) : activeGame === 'emoji-match' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyEmojiMatchOverlay
            ref={emojiMatchRef}
            onBackToArcade={handleReturnToArcade}
            onScoreSaved={(updated) =>
              setRecords((prev) => ({ ...prev, 'emoji-match': updated }))
            }
          />
        </React.Suspense>
      ) : activeGame === 'math_make10' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyMakeTenOverlay
            ref={makeTenRef}
            onBackToArcade={handleReturnToArcade}
            onScoreSaved={(updated) =>
              setRecords((prev) => ({ ...prev, math_make10: updated }))
            }
          />
        </React.Suspense>
      ) : activeGame === 'memory_match' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyMemoryMatchOverlay
            ref={memoryMatchRef}
            onBackToArcade={handleReturnToArcade}
            onScoreSaved={(updated) =>
              setRecords((prev) => ({ ...prev, memory_match: updated }))
            }
          />
        </React.Suspense>
      ) : activeGame === 'treasure_hunt' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyTreasureHuntOverlay
            ref={treasureHuntRef}
            onBackToArcade={handleReturnToArcade}
            onScoreSaved={(updated) =>
              setRecords((prev) => ({ ...prev, treasure_hunt: updated }))
            }
          />
        </React.Suspense>
      ) : activeGame === 'dots_and_boxes' ? (
        <React.Suspense fallback={GAME_LOADING_FALLBACK}>
          <LazyDotsAndBoxesOverlay
            ref={dotsAndBoxesRef}
            onBackToArcade={handleReturnToArcade}
            onScoreSaved={(updated) =>
              setRecords((prev) => ({ ...prev, dots_and_boxes: updated }))
            }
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

          {/* Scrollable Table: Game button | High Score | Player */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <table className="w-full table-fixed border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-[#0A0D13]">
                <tr className="border-b border-white/15 text-xs font-medium tracking-wide text-white/55 uppercase">
                  <th className="w-[46%] pb-2 pr-4 font-medium">Game</th>
                  <th className="w-[24%] pb-2 pr-4 text-right font-medium">
                    High Score
                  </th>
                  <th className="w-[30%] pb-2 text-left font-medium">
                    Player
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {ARCADE_GAMES.map((game, idx) => {
                  const rec = records[game.id];
                  const isFocused = focusedRow === idx;
                  const hasScore =
                    rec.leaderboard.length > 0 || rec.highScore > 0;
                  return (
                    <tr key={game.id}>
                      <td className="py-2 pr-4 align-middle">
                        <button
                          ref={(el) => {
                            rowRefs.current[idx] = el;
                          }}
                          type="button"
                          tabIndex={-1}
                          onFocus={() => setFocusedRow(idx)}
                          onClick={() => setActiveGame(game.id)}
                          className={`min-h-[44px] w-full max-w-[200px] rounded-xl border px-4 text-left text-sm font-medium transition-colors sm:text-base ${
                            isFocused
                              ? 'border-white/90 bg-white/20 text-white'
                              : 'border-white/18 bg-white/8 text-white/85 hover:bg-white/15'
                          }`}
                        >
                          {game.title}
                        </button>
                      </td>
                      <td className="py-2 pr-4 text-right align-middle text-sm font-medium text-white tabular-nums sm:text-base">
                        {hasScore ? rec.highScore : '—'}
                      </td>
                      <td className="truncate py-2 align-middle text-sm text-white/70 sm:text-base">
                        {hasScore ? rec.highScoreName || 'Player' : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/12 pt-3">
            <button
              ref={(el) => {
                rowRefs.current[ARCADE_GAMES.length] = el;
              }}
              type="button"
              tabIndex={-1}
              onFocus={() => setFocusedRow(ARCADE_GAMES.length)}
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
              onFocus={() => setFocusedRow(ARCADE_GAMES.length + 1)}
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
