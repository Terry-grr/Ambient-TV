import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  FileText,
  Info,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  clearDiagnosticsEvents,
  DiagnosticEventItem,
  DIAGNOSTICS_MAX_BYTES,
  DIAGNOSTICS_MAX_ENTRIES,
  DiagnosticsStatusSnapshot,
  readDiagnosticsSnapshot,
} from '../services/diagnosticsLog';

interface TroubleshootingLogModalProps {
  enabled: boolean;
  onStatusSynced?: (status: DiagnosticsStatusSnapshot) => void;
  onClose: () => void;
}

function formatKilobytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatEventTimestamp(rawTs: string): string {
  if (!rawTs) return '—';
  const parsed = new Date(rawTs);
  if (Number.isNaN(parsed.getTime())) {
    return rawTs;
  }
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(
    parsed.getDate()
  )} ${pad2(parsed.getHours())}:${pad2(parsed.getMinutes())}:${pad2(
    parsed.getSeconds()
  )}`;
}

export const TroubleshootingLogModal: React.FC<TroubleshootingLogModalProps> = ({
  enabled,
  onStatusSynced,
  onClose,
}) => {
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'issues'>('all');
  const [events, setEvents] = useState<DiagnosticEventItem[]>([]);
  const [status, setStatus] = useState<DiagnosticsStatusSnapshot | null>(null);
  const [isScrollable, setIsScrollable] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const closeFooterBtnRef = useRef<HTMLButtonElement | null>(null);
  const onStatusSyncedRef = useRef(onStatusSynced);
  const onCloseRef = useRef(onClose);
  const mountedRef = useRef(true);

  useEffect(() => {
    onStatusSyncedRef.current = onStatusSynced;
  }, [onStatusSynced]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await readDiagnosticsSnapshot(DIAGNOSTICS_MAX_ENTRIES);
      if (!mountedRef.current) return;
      setStatus(snap.status);
      setEvents(snap.events);
      onStatusSyncedRef.current?.(snap.status);
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    const onSubBack = (e: Event) => {
      e.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener('tv-modal-subback', onSubBack);
    return () => window.removeEventListener('tv-modal-subback', onSubBack);
  }, []);

  const filteredEvents = useMemo(() => {
    if (filterMode === 'all') return events;
    return events.filter((ev) => ev.level === 'warn' || ev.level === 'error');
  }, [events, filterMode]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const syncScrollable = () => {
      const next = el.scrollHeight > el.clientHeight + 2;
      setIsScrollable((prev) => (prev === next ? prev : next));
    };
    syncScrollable();
    const raf = window.requestAnimationFrame(() => {
      syncScrollable();
      const target =
        el.scrollHeight > el.clientHeight + 2 ? el : closeFooterBtnRef.current;
      if (target) {
        target.dataset.tvFocus = 'true';
        target.focus({ preventScroll: true });
      }
    });
    window.addEventListener('resize', syncScrollable);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', syncScrollable);
    };
  }, [filteredEvents.length, loading]);

  const handleClear = useCallback(async () => {
    if (clearing) return;
    setClearing(true);
    try {
      const nextStatus = await clearDiagnosticsEvents();
      if (!mountedRef.current) return;
      setStatus(nextStatus);
      setEvents([]);
      onStatusSyncedRef.current?.(nextStatus);
    } finally {
      if (mountedRef.current) {
        setClearing(false);
      }
    }
  }, [clearing]);

  const entryCount = status?.entryCount ?? events.length;
  const maxEntries = status?.maxEntries ?? DIAGNOSTICS_MAX_ENTRIES;
  const sizeBytes = status?.sizeBytes ?? 0;
  const maxBytes = status?.maxBytes ?? DIAGNOSTICS_MAX_BYTES;
  const effectiveSavePath =
    status?.savePath || 'Browser localStorage (web preview)';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Troubleshooting Event Log"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="tv-surface flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-white/20 bg-[#0F121A]/96 shadow-2xl backdrop-blur-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <FileText size={17} className="shrink-0 text-white/85" />
            <div className="min-w-0 flex-1">
              <h3 className="font-display truncate text-base font-semibold text-white">
                Troubleshooting Event Log
              </h3>
              <p className="mt-0.5 truncate text-xs text-white/60 font-mono tabular-nums">
                {enabled ? 'Recording On' : 'Recording Off'} · {entryCount} / {maxEntries}{' '}
                events · {formatKilobytes(sizeBytes)} / {formatKilobytes(maxBytes)} cap
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Troubleshooting Event Log"
            className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {/* Save Path & Controls */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-white/10 bg-black/25 px-5 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium text-white/55">
              Save location (no personal data recorded)
            </div>
            <div className="mt-0.5 break-all font-mono text-[11px] text-white/85 select-all">
              {effectiveSavePath}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setFilterMode((prev) => (prev === 'all' ? 'issues' : 'all'))
              }
              className="min-h-[34px] rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15"
            >
              {filterMode === 'all' ? 'Show: All' : 'Show: Warn & Error'}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadSnapshot()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={clearing || entryCount === 0}
              onClick={() => void handleClear()}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/12 px-3 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-40"
            >
              <Trash2 size={13} />
              <span>{clearing ? 'Clearing…' : 'Clear Log'}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Log Body */}
        <div
          ref={scrollRef}
          tabIndex={0}
          data-tv-scroll-body="true"
          data-autofocus="true"
          aria-label="Recent troubleshooting events"
          className="mx-3 my-2 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-transparent px-2.5 py-2 focus:border-white/55 focus:bg-white/[0.03] focus:outline-none"
        >
          {loading ? (
            <div className="py-10 text-center text-xs text-white/60">
              Reading troubleshooting event log…
            </div>
          ) : filteredEvents.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5 text-center text-xs leading-relaxed text-white/65">
              {events.length > 0 && filterMode === 'issues' ? (
                <span>
                  No warnings or errors in the current rolling log ({events.length} info
                  events recorded). Switch filter to <strong>Show: All</strong> to inspect
                  them.
                </span>
              ) : enabled ? (
                <span>
                  Logging is active. Freezes (&gt;1.5s UI stalls), 15s freeze restarts,
                  renderer evictions, memory trims, and anonymous navigation actions will
                  appear here automatically.
                </span>
              ) : (
                <span>
                  Troubleshooting logging is currently <strong>Off</strong> and no entries
                  are saved. Turn on Event Logging in the GitHub tab to record diagnostic
                  events locally.
                </span>
              )}
            </div>
          ) : (
            <div className="divide-y divide-white/8">
              {filteredEvents.map((item, idx) => {
                const isError = item.level === 'error';
                const isWarn = item.level === 'warn';
                return (
                  <div
                    key={`${item.ts}-${item.event}-${idx}`}
                    className="py-2 first:pt-0.5 last:pb-0.5"
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px]">
                      <span className="font-mono text-white/50 tabular-nums">
                        {formatEventTimestamp(item.ts)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono font-semibold ${
                          isError
                            ? 'text-rose-300'
                            : isWarn
                            ? 'text-amber-300'
                            : 'text-white/75'
                        }`}
                      >
                        {isError ? (
                          <XCircle size={12} className="shrink-0" />
                        ) : isWarn ? (
                          <AlertTriangle size={12} className="shrink-0" />
                        ) : (
                          <Info size={12} className="shrink-0 text-white/55" />
                        )}
                        <span>
                          {isError ? 'ERROR' : isWarn ? 'WARN' : 'INFO'}
                        </span>
                      </span>
                      <span className="font-mono text-white/60">{item.source}</span>
                      <span className="font-mono font-semibold text-white">
                        {item.event}
                      </span>
                    </div>
                    {item.detail && (
                      <div className="mt-0.5 break-words pl-0.5 font-mono text-[11px] leading-relaxed text-white/75 tabular-nums">
                        {item.detail}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 px-5 py-3">
          <span className="text-[11px] text-white/50">
            {isScrollable
              ? 'Use Up / Down to scroll events · Newest entries shown first'
              : 'Newest entries shown first · Oldest auto-trim at 256 KB / 500 events'}
          </span>
          <button
            ref={closeFooterBtnRef}
            type="button"
            data-autofocus="true"
            onClick={onClose}
            className="min-h-[38px] shrink-0 whitespace-nowrap rounded-xl bg-white px-5 text-xs font-semibold text-[#07080A] hover:bg-white/90"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
