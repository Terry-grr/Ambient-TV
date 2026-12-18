import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ArrowDownAZ,
  ArrowUpDown,
  ArrowUpZA,
  BookmarkCheck,
  Check,
  ChevronRight,
  Clock,
  Palette,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  AnimationQuality,
  AppDrawerSortMode,
  FerrofluidIntensity,
} from '../types/launcher';
import { FerrofluidAura } from './FerrofluidAura';

export interface AppSortDrawerHandle {
  moveFocus: (dir: 'up' | 'down' | 'left' | 'right') => boolean;
  activateFocused: () => void;
}

interface AppSortDrawerProps {
  isOpen: boolean;
  sortMode: AppDrawerSortMode;
  ferrofluidIntensity: FerrofluidIntensity;
  animationQuality?: AnimationQuality;
  liteMode?: boolean;
  justSavedDefault?: boolean;
  onSelectSortMode: (mode: AppDrawerSortMode) => void;
  onSaveCurrentAsDefault: () => void;
  onClose: () => void;
}

type SortControlId =
  | 'sort-recent'
  | 'sort-az'
  | 'sort-za'
  | 'sort-color'
  | 'sort-default'
  | 'sort-save-default';

const SORT_ITEMS: Array<{
  id: Exclude<SortControlId, 'sort-save-default'>;
  mode: AppDrawerSortMode;
  label: string;
  sub: string;
  icon: typeof Clock;
}> = [
  {
    id: 'sort-recent',
    mode: 'recent',
    label: 'Most Recent Used',
    sub: 'Recently launched apps first',
    icon: Clock,
  },
  {
    id: 'sort-az',
    mode: 'az',
    label: 'A–Z',
    sub: 'Alphabetical ascending',
    icon: ArrowDownAZ,
  },
  {
    id: 'sort-za',
    mode: 'za',
    label: 'Z–A',
    sub: 'Alphabetical descending',
    icon: ArrowUpZA,
  },
  {
    id: 'sort-color',
    mode: 'color',
    label: 'Colour',
    sub: 'Group by icon color spectrum',
    icon: Palette,
  },
  {
    id: 'sort-default',
    mode: 'default',
    label: 'Default',
    sub: 'Restore saved baseline order',
    icon: RotateCcw,
  },
];

const CONTROL_ORDER: SortControlId[] = [
  'sort-recent',
  'sort-az',
  'sort-za',
  'sort-color',
  'sort-default',
  'sort-save-default',
];

export const AppSortDrawer = forwardRef<AppSortDrawerHandle, AppSortDrawerProps>(
  (
    {
      isOpen,
      sortMode,
      ferrofluidIntensity,
      animationQuality,
      liteMode = false,
      justSavedDefault = false,
      onSelectSortMode,
      onSaveCurrentAsDefault,
      onClose,
    },
    ref
  ) => {
    const listRef = useRef<HTMLDivElement | null>(null);
    const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const [focusedId, setFocusedId] = useState<SortControlId>(`sort-${sortMode}`);
    const focusedIdRef = useRef<SortControlId>(`sort-${sortMode}`);
    focusedIdRef.current = focusedId;

    const animQuality: AnimationQuality =
      animationQuality ?? (liteMode ? 'smooth' : 'polished');
    const instantScroll =
      animQuality === 'basic' ||
      (liteMode &&
        animQuality !== 'polished' &&
        animQuality !== 'fluid' &&
        animQuality !== 'spotlight');

    const getRowEl = useCallback(
      (key: string) => rowRefs.current[key] ?? null,
      []
    );

    const wasOpenRef = useRef<boolean>(false);
    const sortModeRef = useRef<AppDrawerSortMode>(sortMode);
    sortModeRef.current = sortMode;

    useEffect(() => {
      if (!isOpen) {
        wasOpenRef.current = false;
        return;
      }
      if (wasOpenRef.current) return;
      wasOpenRef.current = true;
      const initialId: SortControlId = `sort-${sortModeRef.current}`;
      focusedIdRef.current = initialId;
      setFocusedId(initialId);
      const timer = window.setTimeout(() => {
        rowRefs.current[initialId]?.focus({ preventScroll: true });
      }, 20);
      return () => window.clearTimeout(timer);
    }, [isOpen]);

    const activateControl = useCallback(
      (id: SortControlId) => {
        if (id === 'sort-save-default') {
          onSaveCurrentAsDefault();
          return;
        }
        const match = SORT_ITEMS.find((item) => item.id === id);
        if (match) {
          onSelectSortMode(match.mode);
        }
      },
      [onSaveCurrentAsDefault, onSelectSortMode]
    );

    useImperativeHandle(
      ref,
      () => ({
        moveFocus: (dir) => {
          if (!isOpen) return false;
          if (dir === 'right') {
            onClose();
            return true;
          }
          if (dir === 'left') {
            return true;
          }
          const curIdx = CONTROL_ORDER.indexOf(focusedIdRef.current);
          const safeIdx = curIdx >= 0 ? curIdx : 0;
          const nextIdx =
            dir === 'down'
              ? Math.min(CONTROL_ORDER.length - 1, safeIdx + 1)
              : Math.max(0, safeIdx - 1);
          const nextId = CONTROL_ORDER[nextIdx];
          focusedIdRef.current = nextId;
          setFocusedId(nextId);
          const el = rowRefs.current[nextId];
          if (el) {
            el.focus({ preventScroll: true });
            el.scrollIntoView({
              block: 'nearest',
              behavior: instantScroll ? 'auto' : 'smooth',
            });
          }
          return true;
        },
        activateFocused: () => {
          activateControl(focusedIdRef.current);
        },
      }),
      [isOpen, instantScroll, activateControl, onClose]
    );

    if (!isOpen) return null;

    return (
      <div
        className="fixed inset-0 z-40 flex justify-start"
        role="dialog"
        aria-modal="true"
        aria-label="Sort Installed Apps"
      >
        {/* Backdrop click closes drawer */}
        <div
          onClick={onClose}
          className="absolute inset-0 bg-black/45 backdrop-blur-xs transition-opacity"
        />

        {/* Compact Slide-out Sort Drawer matching QuickSettingsDrawer */}
        <aside className="tv-surface relative z-10 flex h-full w-[min(84vw,340px)] flex-col border-r border-white/15 bg-[#0C0F16]/88 p-3 shadow-2xl backdrop-blur-2xl sm:w-[min(36vw,350px)] sm:p-3.5">
          <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-white/10 pb-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white">
                <ArrowUpDown size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-display truncate text-base font-semibold text-white sm:text-lg">
                  Sort Apps
                </h2>
                <p className="truncate text-xs text-white/55">
                  Apps below the divider line
                </p>
              </div>
            </div>
            <button
              type="button"
              tabIndex={-1}
              onClick={onClose}
              aria-label="Close sort menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/8 text-white/80 hover:bg-white/15 hover:text-white"
            >
              <X size={16} />
            </button>
          </div>

          <div
            ref={listRef}
            className="no-scrollbar relative mt-2.5 flex-1 space-y-1.5 overflow-y-auto px-1 py-1"
          >
            <FerrofluidAura
              containerRef={listRef}
              activeKey={focusedId}
              getElementByKey={getRowEl}
              intensity={ferrofluidIntensity}
              animationQuality={animQuality}
              borderRadius={12}
              variant="row"
              liteMode={liteMode}
            />

            {SORT_ITEMS.map((item) => {
              const Icon = item.icon;
              const isSelected = sortMode === item.mode;
              const isFocused = focusedId === item.id;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    rowRefs.current[item.id] = el;
                  }}
                  type="button"
                  onFocus={() => setFocusedId(item.id)}
                  onClick={() => {
                    setFocusedId(item.id);
                    onSelectSortMode(item.mode);
                  }}
                  className={`relative z-10 flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors focus:outline-none ${
                    isFocused
                      ? 'bg-white/14 text-white'
                      : isSelected
                      ? 'bg-white/8 text-white'
                      : 'text-white/80 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        isSelected
                          ? 'bg-white text-[#07080A]'
                          : 'bg-white/10 text-white/85'
                      }`}
                    >
                      <Icon size={17} />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{item.label}</div>
                      <div className="truncate text-xs text-white/55">{item.sub}</div>
                    </div>
                  </div>
                  {isSelected && (
                    <Check size={16} className="shrink-0 text-white" aria-label="Active sort" />
                  )}
                </button>
              );
            })}

            <div className="my-2 border-t border-white/10 pt-2">
              <button
                ref={(el) => {
                  rowRefs.current['sort-save-default'] = el;
                }}
                type="button"
                onFocus={() => setFocusedId('sort-save-default')}
                onClick={() => {
                  setFocusedId('sort-save-default');
                  onSaveCurrentAsDefault();
                }}
                className={`relative z-10 flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-white/15 px-3 py-2 text-left transition-colors focus:outline-none ${
                  focusedId === 'sort-save-default'
                    ? 'bg-white/16 text-white'
                    : 'bg-white/6 text-white/90 hover:bg-white/12'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/12 text-white">
                    <BookmarkCheck size={17} />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      Save Current Order as Default
                    </div>
                    <div className="truncate text-xs text-white/60">
                      {justSavedDefault
                        ? 'Saved current order as Default'
                        : 'Set current list as your baseline Default'}
                    </div>
                  </div>
                </div>
              </button>
            </div>
          </div>

          <button
            type="button"
            tabIndex={-1}
            onClick={onClose}
            className="mt-2 flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs text-white/65 hover:bg-white/10 hover:text-white"
          >
            <span>Press Right or Back to close</span>
            <ChevronRight size={14} />
          </button>
        </aside>
      </div>
    );
  }
);

AppSortDrawer.displayName = 'AppSortDrawer';
