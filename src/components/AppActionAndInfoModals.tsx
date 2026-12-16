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
  ArrowLeftRight,
  Eraser,
  Info,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { AppItem } from '../types/launcher';
import { AppIconGlyph } from './AppIconGlyph';

export interface AppActionHandle {
  moveFocus: (dir: 'up' | 'down' | 'left' | 'right') => boolean;
  activateFocused: () => boolean;
}

export interface SystemAppInfoHandle {
  moveFocus: (dir: 'up' | 'down' | 'left' | 'right') => boolean;
  activateFocused: () => boolean;
}

interface AppActionModalProps {
  app: AppItem;
  from: 'default' | 'drawer';
  canUninstall: boolean;
  isNativeAndroid?: boolean;
  onLaunch: (app: AppItem) => void;
  onOpenInfo: (appId: string) => void;
  onStartMove: (appId: string) => void;
  onUninstall: (appId: string) => void;
  onClose: () => void;
}

export const AppActionModal = forwardRef<AppActionHandle, AppActionModalProps>(
  (
    {
      app,
      from,
      canUninstall,
      isNativeAndroid = false,
      onLaunch,
      onOpenInfo,
      onStartMove,
      onUninstall,
      onClose,
    },
    ref
  ) => {
    const [confirmUninstall, setConfirmUninstall] = useState(false);
    const [focusedId, setFocusedId] = useState<string>('aa-launch');
    const focusedIdRef = useRef<string>('aa-launch');
    focusedIdRef.current = focusedId;

    const controlRefs = useRef<Record<string, HTMLElement | null>>({});
    const setControlRef = useCallback(
      (id: string) => (el: HTMLElement | null) => {
        controlRefs.current[id] = el;
      },
      []
    );

    const setFocus = useCallback((nextId: string) => {
      focusedIdRef.current = nextId;
      setFocusedId(nextId);
    }, []);

    useEffect(() => {
      setConfirmUninstall(false);
      setFocus('aa-launch');
    }, [app.id, setFocus]);

    useEffect(() => {
      if (!confirmUninstall) return;
      const onSubBack = (e: Event) => {
        e.preventDefault();
        setConfirmUninstall(false);
        setFocus('aa-uninstall');
      };
      window.addEventListener('tv-modal-subback', onSubBack);
      return () => window.removeEventListener('tv-modal-subback', onSubBack);
    }, [confirmUninstall, setFocus]);

    const navigationRows = useMemo<string[][]>(() => {
      const rows: string[][] = [['aa-close']];
      if (confirmUninstall) {
        rows.push(['aa-confirm-cancel', 'aa-confirm-uninstall']);
      } else {
        rows.push(['aa-launch']);
        if (from === 'drawer') {
          rows.push(['aa-move']);
        }
        rows.push(['aa-info']);
        if (from === 'drawer' && canUninstall) {
          rows.push(['aa-uninstall']);
        }
      }
      return rows;
    }, [confirmUninstall, from, canUninstall]);

    useEffect(() => {
      const allIds = navigationRows.flat();
      const defaultId = confirmUninstall ? 'aa-confirm-cancel' : 'aa-launch';
      const targetId = allIds.includes(focusedId) ? focusedId : defaultId;
      if (targetId !== focusedId) {
        focusedIdRef.current = targetId;
        setFocusedId(targetId);
        return;
      }
      const raf = window.requestAnimationFrame(() => {
        const el = controlRefs.current[targetId];
        if (!el) return;
        if (document.activeElement !== el) {
          el.focus({ preventScroll: true });
        }
        el.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: isNativeAndroid ? 'auto' : 'smooth',
        });
      });
      return () => window.cancelAnimationFrame(raf);
    }, [focusedId, confirmUninstall, navigationRows, isNativeAndroid]);

    useImperativeHandle(
      ref,
      () => ({
        moveFocus: (dir) => {
          const rows = navigationRows;
          const curId = focusedIdRef.current;

          let r = -1;
          let c = -1;
          for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
            const colIdx = rows[rowIdx].indexOf(curId);
            if (colIdx !== -1) {
              r = rowIdx;
              c = colIdx;
              break;
            }
          }
          if (r === -1) {
            setFocus(confirmUninstall ? 'aa-confirm-cancel' : 'aa-launch');
            return true;
          }

          let nextId: string | null = null;
          if (dir === 'left') {
            if (c > 0) {
              nextId = rows[r][c - 1];
            }
          } else if (dir === 'right') {
            if (c < rows[r].length - 1) {
              nextId = rows[r][c + 1];
            }
          } else if (dir === 'down') {
            if (r < rows.length - 1) {
              const nextRow = rows[r + 1];
              nextId = nextRow[Math.min(c, nextRow.length - 1)] ?? null;
            }
          } else if (dir === 'up') {
            if (r > 0) {
              const prevRow = rows[r - 1];
              nextId = prevRow[Math.min(c, prevRow.length - 1)] ?? null;
            }
          }

          if (nextId && nextId !== curId) {
            setFocus(nextId);
          }
          return true;
        },
        activateFocused: () => {
          const el = controlRefs.current[focusedIdRef.current];
          if (!el) return false;
          el.click();
          return true;
        },
      }),
      [navigationRows, confirmUninstall, setFocus]
    );

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label={`${app.name} options`}
        data-react-focus-managed="true"
      >
        <div className="tv-surface max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#10131C]/92 p-4 shadow-2xl backdrop-blur-2xl sm:rounded-3xl">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex aspect-video w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-[#050608]">
                {app.iconDataUrl ? (
                  <img
                    src={app.iconDataUrl}
                    alt=""
                    aria-hidden="true"
                    className={
                      app.iconIsBanner
                        ? 'h-full w-full object-cover'
                        : 'h-full w-full object-contain p-1'
                    }
                  />
                ) : (
                  <AppIconGlyph iconKey={app.iconKey} accentColor={app.accentColor} size={24} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-display truncate text-lg font-semibold text-white">
                  {app.name}
                </h3>
                <p className="truncate text-xs text-white/60 sm:text-sm">
                  {app.category} · v{app.version}
                </p>
              </div>
            </div>
            <button
              ref={setControlRef('aa-close')}
              type="button"
              data-dialog-close="true"
              data-tv-focus={focusedId === 'aa-close' ? 'true' : undefined}
              onFocus={() => setFocus('aa-close')}
              onClick={() => {
                setFocus('aa-close');
                onClose();
              }}
              aria-label="Close app menu"
              className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X size={20} />
            </button>
          </div>

          {confirmUninstall ? (
            <div className="pt-3">
              <p className="text-sm text-white/85">
                Uninstall <strong>{app.name}</strong> from the launcher? You can
                restore default apps anytime in Launcher Settings.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  ref={setControlRef('aa-confirm-cancel')}
                  type="button"
                  data-tv-focus={focusedId === 'aa-confirm-cancel' ? 'true' : undefined}
                  onFocus={() => setFocus('aa-confirm-cancel')}
                  onClick={() => {
                    setConfirmUninstall(false);
                    setFocus('aa-uninstall');
                  }}
                  className="min-h-[38px] flex-1 rounded-xl border border-white/15 bg-white/8 text-sm font-medium text-white hover:bg-white/15"
                >
                  Cancel
                </button>
                <button
                  ref={setControlRef('aa-confirm-uninstall')}
                  type="button"
                  data-tv-focus={focusedId === 'aa-confirm-uninstall' ? 'true' : undefined}
                  onFocus={() => setFocus('aa-confirm-uninstall')}
                  onClick={() => {
                    setFocus('aa-confirm-uninstall');
                    onUninstall(app.id);
                  }}
                  className="min-h-[38px] flex-1 rounded-xl bg-red-500/90 text-sm font-semibold text-white hover:bg-red-500"
                >
                  Uninstall
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-1.5">
              <button
                ref={setControlRef('aa-launch')}
                type="button"
                data-tv-focus={focusedId === 'aa-launch' ? 'true' : undefined}
                onFocus={() => setFocus('aa-launch')}
                onClick={() => {
                  setFocus('aa-launch');
                  onLaunch(app);
                }}
                className="flex min-h-[42px] w-full items-center gap-3 rounded-xl border border-white/10 bg-white/8 px-3.5 text-left text-sm font-medium text-white hover:bg-white/15"
              >
                <Play size={17} className="text-white/80" />
                <span>Open {app.name}</span>
              </button>

              {from === 'drawer' && (
                <button
                  ref={setControlRef('aa-move')}
                  type="button"
                  data-tv-focus={focusedId === 'aa-move' ? 'true' : undefined}
                  onFocus={() => setFocus('aa-move')}
                  onClick={() => {
                    setFocus('aa-move');
                    onStartMove(app.id);
                  }}
                  className="flex min-h-[42px] w-full items-center gap-3 rounded-xl border border-white/10 bg-white/8 px-3.5 text-left text-sm font-medium text-white hover:bg-white/15"
                >
                  <ArrowLeftRight size={17} className="text-white/80" />
                  <span>Move</span>
                </button>
              )}

              <button
                ref={setControlRef('aa-info')}
                type="button"
                data-tv-focus={focusedId === 'aa-info' ? 'true' : undefined}
                onFocus={() => setFocus('aa-info')}
                onClick={() => {
                  setFocus('aa-info');
                  onOpenInfo(app.id);
                }}
                className="flex min-h-[42px] w-full items-center gap-3 rounded-xl border border-white/10 bg-white/8 px-3.5 text-left text-sm font-medium text-white hover:bg-white/15"
              >
                <Info size={17} className="text-white/80" />
                <span>System App Info</span>
              </button>

              {from === 'drawer' && canUninstall && (
                <button
                  ref={setControlRef('aa-uninstall')}
                  type="button"
                  data-tv-focus={focusedId === 'aa-uninstall' ? 'true' : undefined}
                  onFocus={() => setFocus('aa-uninstall')}
                  onClick={() => {
                    setConfirmUninstall(true);
                    setFocus('aa-confirm-cancel');
                  }}
                  className="flex min-h-[42px] w-full items-center gap-3 rounded-xl border border-red-400/20 bg-red-500/10 px-3.5 text-left text-sm font-medium text-red-200 hover:bg-red-500/20"
                >
                  <Trash2 size={17} className="text-red-300" />
                  <span>Uninstall</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

AppActionModal.displayName = 'AppActionModal';

interface SystemAppInfoModalProps {
  app: AppItem;
  canUninstall: boolean;
  isNativeAndroid?: boolean;
  onLaunch: (app: AppItem) => void;
  onClearCache: (appId: string) => void;
  onOpenNativeDetails?: (packageName: string) => void;
  onUninstall: (appId: string) => void;
  onClose: () => void;
}

export const SystemAppInfoModal = forwardRef<SystemAppInfoHandle, SystemAppInfoModalProps>(
  (
    {
      app,
      canUninstall,
      isNativeAndroid = false,
      onLaunch,
      onClearCache,
      onOpenNativeDetails,
      onUninstall,
      onClose,
    },
    ref
  ) => {
    const [statusNote, setStatusNote] = useState<string | null>(null);
    const [confirmUninstall, setConfirmUninstall] = useState(false);
    const [focusedId, setFocusedId] = useState<string>('si-open');
    const focusedIdRef = useRef<string>('si-open');
    focusedIdRef.current = focusedId;

    const controlRefs = useRef<Record<string, HTMLElement | null>>({});
    const setControlRef = useCallback(
      (id: string) => (el: HTMLElement | null) => {
        controlRefs.current[id] = el;
      },
      []
    );

    const setFocus = useCallback((nextId: string) => {
      focusedIdRef.current = nextId;
      setFocusedId(nextId);
    }, []);

    const isNativePkg = app.id.startsWith('pkg:');

    useEffect(() => {
      setConfirmUninstall(false);
      setStatusNote(null);
      setFocus('si-open');
    }, [app.id, setFocus]);

    useEffect(() => {
      if (!confirmUninstall) return;
      const onSubBack = (e: Event) => {
        e.preventDefault();
        setConfirmUninstall(false);
        setFocus('si-uninstall');
      };
      window.addEventListener('tv-modal-subback', onSubBack);
      return () => window.removeEventListener('tv-modal-subback', onSubBack);
    }, [confirmUninstall, setFocus]);

    const getNavigationRows = useCallback((): string[][] => {
      const isSmUp = typeof window !== 'undefined' && window.innerWidth >= 640;
      const rows: string[][] = [['si-close']];
      if (canUninstall) {
        if (isSmUp) {
          rows.push(['si-open', 'si-secondary', 'si-uninstall']);
        } else {
          rows.push(['si-open', 'si-secondary']);
          rows.push(['si-uninstall']);
        }
      } else {
        rows.push(['si-open', 'si-secondary']);
      }
      if (confirmUninstall) {
        rows.push(['si-confirm-cancel', 'si-confirm-uninstall']);
      }
      rows.push(['si-clear-cache']);
      return rows;
    }, [canUninstall, confirmUninstall]);

    useEffect(() => {
      const allIds = getNavigationRows().flat();
      const targetId = allIds.includes(focusedId) ? focusedId : 'si-open';
      if (targetId !== focusedId) {
        focusedIdRef.current = targetId;
        setFocusedId(targetId);
        return;
      }
      const raf = window.requestAnimationFrame(() => {
        const el = controlRefs.current[targetId];
        if (!el) return;
        if (document.activeElement !== el) {
          el.focus({ preventScroll: true });
        }
        el.scrollIntoView({
          block: 'nearest',
          inline: 'nearest',
          behavior: isNativeAndroid ? 'auto' : 'smooth',
        });
      });
      return () => window.cancelAnimationFrame(raf);
    }, [focusedId, getNavigationRows, isNativeAndroid]);

    useImperativeHandle(
      ref,
      () => ({
        moveFocus: (dir) => {
          const rows = getNavigationRows();
          const curId = focusedIdRef.current;

          let r = -1;
          let c = -1;
          for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
            const colIdx = rows[rowIdx].indexOf(curId);
            if (colIdx !== -1) {
              r = rowIdx;
              c = colIdx;
              break;
            }
          }
          if (r === -1) {
            setFocus('si-open');
            return true;
          }

          let nextId: string | null = null;
          if (dir === 'left') {
            if (c > 0) {
              nextId = rows[r][c - 1];
            }
          } else if (dir === 'right') {
            if (c < rows[r].length - 1) {
              nextId = rows[r][c + 1];
            }
          } else if (dir === 'down') {
            if (r < rows.length - 1) {
              const nextRow = rows[r + 1];
              nextId = nextRow[Math.min(c, nextRow.length - 1)] ?? null;
            }
          } else if (dir === 'up') {
            if (r > 0) {
              const prevRow = rows[r - 1];
              nextId = prevRow[Math.min(c, prevRow.length - 1)] ?? null;
            }
          }

          if (nextId && nextId !== curId) {
            setFocus(nextId);
          }
          return true;
        },
        activateFocused: () => {
          const el = controlRefs.current[focusedIdRef.current];
          if (!el) return false;
          el.click();
          return true;
        },
      }),
      [getNavigationRows, setFocus]
    );

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-md"
        role="dialog"
        aria-modal="true"
        aria-label={`System App Info for ${app.name}`}
        data-react-focus-managed="true"
      >
        <div className="tv-surface max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/15 bg-[#0F121A]/95 p-4 shadow-2xl backdrop-blur-2xl sm:rounded-3xl sm:p-5">
          <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex aspect-video w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-[#050608]">
                {app.iconDataUrl ? (
                  <img
                    src={app.iconDataUrl}
                    alt=""
                    aria-hidden="true"
                    className={
                      app.iconIsBanner
                        ? 'h-full w-full object-cover'
                        : 'h-full w-full object-contain p-1'
                    }
                  />
                ) : (
                  <AppIconGlyph iconKey={app.iconKey} accentColor={app.accentColor} size={28} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-white/55 sm:text-sm">System App Info</p>
                <h2 className="font-display truncate text-xl font-semibold text-white sm:text-2xl">
                  {app.name}
                </h2>
                <p className="truncate text-xs text-white/60 sm:text-sm">
                  {app.packageName} · Version {app.version}
                </p>
              </div>
            </div>
            <button
              ref={setControlRef('si-close')}
              type="button"
              data-dialog-close="true"
              data-tv-focus={focusedId === 'si-close' ? 'true' : undefined}
              onFocus={() => setFocus('si-close')}
              onClick={() => {
                setFocus('si-close');
                onClose();
              }}
              aria-label="Close System App Info"
              className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X size={20} />
            </button>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-white/80 sm:text-base">
            {app.description}
          </p>

          {statusNote && (
            <div className="mt-2.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs text-white sm:text-sm">
              {statusNote}
            </div>
          )}

          {/* Primary Action Bar */}
          <div className="mt-3.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <button
              ref={setControlRef('si-open')}
              type="button"
              data-tv-focus={focusedId === 'si-open' ? 'true' : undefined}
              onFocus={() => setFocus('si-open')}
              onClick={() => {
                setFocus('si-open');
                onLaunch(app);
              }}
              className="flex min-h-[38px] items-center justify-center gap-2 rounded-xl bg-white px-3 text-xs font-semibold text-[#07080A] hover:bg-white/90 sm:text-sm"
            >
              <Play size={15} />
              <span>Open</span>
            </button>
            {isNativePkg && onOpenNativeDetails ? (
              <button
                ref={setControlRef('si-secondary')}
                type="button"
                data-tv-focus={focusedId === 'si-secondary' ? 'true' : undefined}
                onFocus={() => setFocus('si-secondary')}
                onClick={() => {
                  setFocus('si-secondary');
                  onOpenNativeDetails(app.packageName);
                }}
                className="flex min-h-[38px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
              >
                <Info size={14} />
                <span>Android Info</span>
              </button>
            ) : (
              <button
                ref={setControlRef('si-secondary')}
                type="button"
                data-tv-focus={focusedId === 'si-secondary' ? 'true' : undefined}
                onFocus={() => setFocus('si-secondary')}
                onClick={() => {
                  setFocus('si-secondary');
                  setStatusNote(`${app.name} background process stopped.`);
                }}
                className="flex min-h-[38px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
              >
                <Square size={14} />
                <span>Force Stop</span>
              </button>
            )}
            {canUninstall && (
              <button
                ref={setControlRef('si-uninstall')}
                type="button"
                data-tv-focus={focusedId === 'si-uninstall' ? 'true' : undefined}
                onFocus={() => setFocus('si-uninstall')}
                onClick={() => {
                  setConfirmUninstall(true);
                  setFocus('si-confirm-cancel');
                }}
                className="col-span-2 flex min-h-[38px] items-center justify-center gap-2 rounded-xl border border-red-400/25 bg-red-500/12 px-3 text-xs font-medium text-red-200 hover:bg-red-500/20 sm:col-span-1"
              >
                <Trash2 size={14} />
                <span>Uninstall</span>
              </button>
            )}
          </div>

          {confirmUninstall && (
            <div className="mt-3 rounded-xl border border-red-400/30 bg-red-500/10 p-3">
              <p className="text-xs text-red-100">
                Remove <strong>{app.name}</strong> from your launcher?
              </p>
              <div className="mt-2.5 flex gap-2">
                <button
                  ref={setControlRef('si-confirm-cancel')}
                  type="button"
                  data-tv-focus={focusedId === 'si-confirm-cancel' ? 'true' : undefined}
                  onFocus={() => setFocus('si-confirm-cancel')}
                  onClick={() => {
                    setConfirmUninstall(false);
                    setFocus('si-uninstall');
                  }}
                  className="min-h-[36px] flex-1 rounded-xl border border-white/15 bg-white/8 text-xs font-medium text-white"
                >
                  Cancel
                </button>
                <button
                  ref={setControlRef('si-confirm-uninstall')}
                  type="button"
                  data-tv-focus={focusedId === 'si-confirm-uninstall' ? 'true' : undefined}
                  onFocus={() => setFocus('si-confirm-uninstall')}
                  onClick={() => {
                    setFocus('si-confirm-uninstall');
                    onUninstall(app.id);
                  }}
                  className="min-h-[36px] flex-1 rounded-xl bg-red-500 text-xs font-semibold text-white"
                >
                  Confirm Uninstall
                </button>
              </div>
            </div>
          )}

          {/* Storage & Cache */}
          <div className="mt-3 rounded-xl border border-white/10 bg-black/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <h3 className="text-xs font-semibold text-white">Storage Used</h3>
                <p className="mt-0.5 text-xs text-white/65 tabular-nums">
                  App: {app.sizeMb} MB · Cache: {app.cacheMb} MB · Total:{' '}
                  {app.sizeMb + app.cacheMb} MB
                </p>
              </div>
              <button
                ref={setControlRef('si-clear-cache')}
                type="button"
                data-tv-focus={focusedId === 'si-clear-cache' ? 'true' : undefined}
                onFocus={() => setFocus('si-clear-cache')}
                onClick={() => {
                  setFocus('si-clear-cache');
                  onClearCache(app.id);
                  setStatusNote(`Cleared ${app.cacheMb} MB cache for ${app.name}.`);
                }}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
              >
                <Eraser size={14} />
                <span>Clear Cache</span>
              </button>
            </div>
          </div>

          {/* Permissions */}
          <div className="mt-2.5 rounded-xl border border-white/10 bg-black/30 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <ShieldCheck size={15} className="text-white/75" />
              <span>Permissions</span>
            </div>
            <ul className="mt-1.5 space-y-0.5 text-xs text-white/65">
              {app.permissions.map((perm) => (
                <li key={perm}>· {perm}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    );
  }
);

SystemAppInfoModal.displayName = 'SystemAppInfoModal';
