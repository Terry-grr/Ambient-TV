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
  getArcadeGameRecord,
} from '../utils/arcadeScores';
import {
  BlockBreakerHandle,
  BlockBreakerOverlay,
} from './BlockBreakerOverlay';
import {
  SnakeArcadeHandle,
  SnakeArcadeOverlay,
  SnakeDirection,
} from './SnakeArcadeOverlay';
import {
  EmojiMatchHandle,
  EmojiMatchOverlay,
} from './EmojiMatchOverlay';
import { MakeTenHandle, MakeTenOverlay } from './MakeTenOverlay';
import {
  MemoryMatchHandle,
  MemoryMatchOverlay,
} from './MemoryMatchOverlay';
import { SoarArcadeHandle, SoarArcadeOverlay } from './SoarArcadeOverlay';
import {
  TreasureHuntHandle,
  TreasureHuntOverlay,
} from './TreasureHuntOverlay';

export interface ArcadeOverlayHandle {
  handleDirection: (dir: SnakeDirection) => void;
  handleConfirm: () => void;
  handleBack: () => void;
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
];

export const ArcadeOverlay = forwardRef<
  ArcadeOverlayHandle,
  ArcadeOverlayProps
>(({ isOpen, onClose }, ref) => {
  const [activeGame, setActiveGame] = useState<ArcadeGameId | null>(null);
  const [focusedRow, setFocusedRow] = useState<number>(0); // 0..games.length-1 = game buttons, games.length = Back button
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
    })
  );

  const snakeRef = useRef<SnakeArcadeHandle | null>(null);
  const blockBreakerRef = useRef<BlockBreakerHandle | null>(null);
  const soarRef = useRef<SoarArcadeHandle | null>(null);
  const emojiMatchRef = useRef<EmojiMatchHandle | null>(null);
  const makeTenRef = useRef<MakeTenHandle | null>(null);
  const memoryMatchRef = useRef<MemoryMatchHandle | null>(null);
  const treasureHuntRef = useRef<TreasureHuntHandle | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeGameRef = useRef<ArcadeGameId | null>(activeGame);
  activeGameRef.current = activeGame;
  const focusedRowRef = useRef<number>(focusedRow);
  focusedRowRef.current = focusedRow;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || activeGame !== null) return;
    const el = rowRefs.current[focusedRow];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, activeGame, focusedRow]);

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
      return;
    }
    refreshRecords();
    setActiveGame(null);
    setFocusedRow(0);
    return () => {
      try {
        window.AmbientHomeGuard?.setGameModalActive?.(false);
      } catch {
        // Ignore native bridge call errors
      }
    };
  }, [isOpen, refreshRecords]);

  const handleReturnToArcade = useCallback(() => {
    refreshRecords();
    setActiveGame(null);
  }, [refreshRecords]);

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
    const maxIdx = ARCADE_GAMES.length; // Back button sits right after games
    if (dir === 'up') {
      setFocusedRow((prev) => Math.max(0, prev - 1));
    } else if (dir === 'down') {
      setFocusedRow((prev) => Math.min(maxIdx, prev + 1));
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
    const idx = focusedRowRef.current;
    if (idx >= ARCADE_GAMES.length) {
      onCloseRef.current();
      return;
    }
    const selected = ARCADE_GAMES[idx];
    if (selected) {
      setActiveGame(selected.id);
    }
  }, []);

  const handleBack = useCallback(() => {
    if (
      activeGameRef.current === 'snake-one' ||
      activeGameRef.current === 'snake'
    ) {
      snakeRef.current?.handleBack();
      return;
    }
    if (activeGameRef.current === 'block-breaker') {
      blockBreakerRef.current?.handleBack();
      return;
    }
    if (activeGameRef.current === 'soar') {
      soarRef.current?.handleBack();
      return;
    }
    if (activeGameRef.current === 'emoji-match') {
      emojiMatchRef.current?.handleBack();
      return;
    }
    if (activeGameRef.current === 'math_make10') {
      makeTenRef.current?.handleBack();
      return;
    }
    if (activeGameRef.current === 'memory_match') {
      memoryMatchRef.current?.handleBack();
      return;
    }
    if (activeGameRef.current === 'treasure_hunt') {
      treasureHuntRef.current?.handleBack();
      return;
    }
    onCloseRef.current();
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
        <SnakeArcadeOverlay
          key={activeGame}
          ref={snakeRef}
          variant={activeGame === 'snake-one' ? 'snake-one' : 'snake-two'}
          onBackToArcade={handleReturnToArcade}
          onScoreSaved={(updated) =>
            setRecords((prev) => ({ ...prev, [activeGame]: updated }))
          }
        />
      ) : activeGame === 'block-breaker' ? (
        <BlockBreakerOverlay
          ref={blockBreakerRef}
          onBackToArcade={handleReturnToArcade}
          onScoreSaved={(updated) =>
            setRecords((prev) => ({ ...prev, 'block-breaker': updated }))
          }
        />
      ) : activeGame === 'soar' ? (
        <SoarArcadeOverlay
          ref={soarRef}
          onBackToArcade={handleReturnToArcade}
          onScoreSaved={(updated) =>
            setRecords((prev) => ({ ...prev, soar: updated }))
          }
        />
      ) : activeGame === 'emoji-match' ? (
        <EmojiMatchOverlay
          ref={emojiMatchRef}
          onBackToArcade={handleReturnToArcade}
          onScoreSaved={(updated) =>
            setRecords((prev) => ({ ...prev, 'emoji-match': updated }))
          }
        />
      ) : activeGame === 'math_make10' ? (
        <MakeTenOverlay
          ref={makeTenRef}
          onBackToArcade={handleReturnToArcade}
          onScoreSaved={(updated) =>
            setRecords((prev) => ({ ...prev, math_make10: updated }))
          }
        />
      ) : activeGame === 'memory_match' ? (
        <MemoryMatchOverlay
          ref={memoryMatchRef}
          onBackToArcade={handleReturnToArcade}
          onScoreSaved={(updated) =>
            setRecords((prev) => ({ ...prev, memory_match: updated }))
          }
        />
      ) : activeGame === 'treasure_hunt' ? (
        <TreasureHuntOverlay
          ref={treasureHuntRef}
          onBackToArcade={handleReturnToArcade}
          onScoreSaved={(updated) =>
            setRecords((prev) => ({ ...prev, treasure_hunt: updated }))
          }
        />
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

          <div className="flex shrink-0 justify-start border-t border-white/12 pt-3">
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
          </div>
        </div>
      )}
    </div>
  );
});

ArcadeOverlay.displayName = 'ArcadeOverlay';
