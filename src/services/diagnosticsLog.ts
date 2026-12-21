import { Capacitor } from '@capacitor/core';
import {
  appendNativeDiagnosticsEvents,
  clearNativeDiagnosticsLog,
  getNativeDiagnosticsStatus,
  NativeDiagnosticsAppendEventPayload,
  readNativeDiagnosticsEvents,
  setNativeDiagnosticsEnabled,
} from './systemSettings';

export const DIAGNOSTICS_MAX_ENTRIES = 500;
export const DIAGNOSTICS_MAX_BYTES = 262_144; // 256 KB
const LOCAL_STORAGE_LOG_KEY = 'ambient_tv_diagnostics_log_v1';
const LOCAL_STORAGE_ENABLED_KEY = 'ambient_tv_diagnostics_enabled_v1';
const WEB_FREEZE_RESTARTS_KEY = 'ambient_tv_freeze_restarts_v1';
const CLEAR_TRANSIENT_OVERLAYS_KEY = 'ambient_tv_clear_transient_ui_v1';

export type DiagnosticLevel = 'info' | 'warn' | 'error';
export type DiagnosticSource =
  | 'native'
  | 'ui'
  | 'wallpaper'
  | 'weather'
  | 'storage'
  | 'runtime';

export interface DiagnosticEventItem {
  ts: string;
  level: DiagnosticLevel;
  source: string;
  event: string;
  detail: string;
}

export interface DiagnosticsStatusSnapshot {
  enabled: boolean;
  entryCount: number;
  maxEntries: number;
  sizeBytes: number;
  maxBytes: number;
  primaryPath: string;
  mirrorPath: string;
  isMirroredToDownloads: boolean;
  savePath: string;
}

export interface ForegroundMonitorContext {
  screen: string;
  modal: string;
  albumTab: string;
  tier: string;
  poolCount: number;
  localPhotoCount: number;
  interactiveActive: boolean;
}

const URL_REGEX = /https?:\/\/[^\s"'<>]+/gi;
const URI_SCHEME_REGEX = /(?:file|content|ftp):\/\/[^\s"'<>]+/gi;
const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const IPV4_REGEX = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g;
const IPV6_REGEX = /\b(?:[0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{1,4}\b/g;
const PATH_REGEX = /\/(?:storage|sdcard|data|mnt|Users|home)\/[^\s"',;]+/g;
const DQUOTED_REGEX = /"[^"]{0,120}"/g;
const SQUOTED_REGEX = /'[^']{0,120}'/g;

let memoryEnabled = false;
const diagnosticsEnabledListeners = new Set<(enabled: boolean) => void>();
let currentAlbumTab = 'none';
let pendingQueue: NativeDiagnosticsAppendEventPayload[] = [];
let flushTimer: number | null = null;
let flushing = false;
let globalHooksInstalled = false;

export function setDiagnosticAlbumTab(tab: string): void {
  currentAlbumTab = sanitizeIdentifier(tab || 'none', 'none', 24).toLowerCase();
}

export function getDiagnosticAlbumTab(): string {
  return currentAlbumTab;
}

export function sanitizeDiagnosticText(raw: string | undefined | null, maxLen = 200): string {
  if (!raw) return '';
  let clean = String(raw)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\|/g, '/')
    .trim();
  if (!clean) return '';
  clean = clean
    .replace(URL_REGEX, '[url]')
    .replace(URI_SCHEME_REGEX, '[uri]')
    .replace(EMAIL_REGEX, '[email]')
    .replace(IPV4_REGEX, '[ip]')
    .replace(IPV6_REGEX, '[ip]')
    .replace(PATH_REGEX, '[path]')
    .replace(DQUOTED_REGEX, '"[redacted]"')
    .replace(SQUOTED_REGEX, "'[redacted]'")
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (clean.length > maxLen) {
    return `${clean.slice(0, Math.max(0, maxLen - 3))}...`;
  }
  return clean;
}

function sanitizeIdentifier(raw: string, fallback: string, maxLen = 48): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_.-]/g, '_').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function formatDiagnosticDetail(
  fields?: Record<string, string | number | boolean | null | undefined>
): string {
  if (!fields) return '';
  const parts: string[] = [];
  for (const [rawKey, rawVal] of Object.entries(fields)) {
    if (rawVal === null || rawVal === undefined) continue;
    const key = sanitizeIdentifier(rawKey, '', 32);
    if (!key) continue;
    if (typeof rawVal === 'boolean' || typeof rawVal === 'number') {
      if (typeof rawVal === 'number' && !Number.isFinite(rawVal)) continue;
      parts.push(`${key}=${String(rawVal)}`);
    } else {
      const cleanVal = sanitizeDiagnosticText(String(rawVal), 72).replace(/\s+/g, '_');
      if (cleanVal) {
        parts.push(`${key}=${cleanVal}`);
      }
    }
  }
  const combined = parts.join(' ');
  return combined.length > 240 ? `${combined.slice(0, 237)}...` : combined;
}

function formatLineForWebBuffer(ev: NativeDiagnosticsAppendEventPayload): string {
  const lvl =
    ev.level === 'error' ? 'ERROR' : ev.level === 'warn' ? 'WARN' : 'INFO';
  const src = sanitizeIdentifier(ev.source, 'runtime', 24).toLowerCase();
  const evt = sanitizeIdentifier(ev.event, 'event', 48).toLowerCase();
  const det = sanitizeDiagnosticText(ev.detail, 240);
  return det
    ? `${ev.ts} | ${lvl} | ${src} | ${evt} | ${det}`
    : `${ev.ts} | ${lvl} | ${src} | ${evt}`;
}

function parseWebLine(line: string): DiagnosticEventItem {
  const parts = line.split(' | ');
  const ts = parts[0]?.trim() || '';
  const rawLvl = (parts[1]?.trim() || 'INFO').toLowerCase();
  const level: DiagnosticLevel =
    rawLvl === 'error' ? 'error' : rawLvl === 'warn' ? 'warn' : 'info';
  const source = parts[2]?.trim() || 'runtime';
  const event = parts[3]?.trim() || 'event';
  const detail = parts.slice(4).join(' | ').trim();
  return { ts, level, source, event, detail };
}

function readWebLines(): string[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((line): line is string => typeof line === 'string' && line.trim().length > 0);
  } catch {
    return [];
  }
}

function writeWebLines(lines: string[]): number {
  const trimmed = [...lines];
  while (trimmed.length > DIAGNOSTICS_MAX_ENTRIES) {
    trimmed.shift();
  }
  const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const byteLen = (s: string) => (enc ? enc.encode(s).length + 1 : s.length * 2 + 1);
  let totalBytes = trimmed.reduce((sum, l) => sum + byteLen(l), 0);
  while (totalBytes > DIAGNOSTICS_MAX_BYTES && trimmed.length > 1) {
    const removed = trimmed.shift();
    if (removed) totalBytes -= byteLen(removed);
  }
  try {
    window.localStorage.setItem(LOCAL_STORAGE_LOG_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
  return totalBytes;
}

function getWebStatusSnapshot(): DiagnosticsStatusSnapshot {
  const lines = readWebLines();
  const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const sizeBytes = lines.reduce(
    (sum, l) => sum + (enc ? enc.encode(l).length + 1 : l.length + 1),
    0
  );
  return {
    enabled: memoryEnabled,
    entryCount: lines.length,
    maxEntries: DIAGNOSTICS_MAX_ENTRIES,
    sizeBytes,
    maxBytes: DIAGNOSTICS_MAX_BYTES,
    primaryPath: 'Browser localStorage (web preview)',
    mirrorPath: '',
    isMirroredToDownloads: false,
    savePath: 'Browser localStorage (web preview)',
  };
}

export function setDiagnosticsMemoryEnabled(enabled: boolean): void {
  const next = Boolean(enabled);
  const changed = memoryEnabled !== next;
  memoryEnabled = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_STORAGE_ENABLED_KEY, memoryEnabled ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }
  if (!memoryEnabled) {
    pendingQueue = [];
    if (flushTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(flushTimer);
      flushTimer = null;
    }
  }
  if (changed) {
    for (const listener of diagnosticsEnabledListeners) {
      listener(memoryEnabled);
    }
  }
}

export function isDiagnosticsEnabled(): boolean {
  return memoryEnabled;
}

export async function syncDiagnosticsEnabledToPlatform(
  enabled: boolean
): Promise<DiagnosticsStatusSnapshot> {
  setDiagnosticsMemoryEnabled(enabled);
  if (Capacitor.isNativePlatform()) {
    const nativeStatus = await setNativeDiagnosticsEnabled(enabled);
    if (nativeStatus) {
      return nativeStatus;
    }
  } else if (enabled) {
    recordDiagnosticEvent('info', 'ui', 'diag_logging_enabled', { preview: true }, true);
  }
  return await getDiagnosticsStatusSnapshot();
}

export async function getDiagnosticsStatusSnapshot(): Promise<DiagnosticsStatusSnapshot> {
  if (Capacitor.isNativePlatform()) {
    const nativeStatus = await getNativeDiagnosticsStatus();
    if (nativeStatus) return nativeStatus;
  }
  return getWebStatusSnapshot();
}

export async function readDiagnosticsSnapshot(
  limit = DIAGNOSTICS_MAX_ENTRIES
): Promise<{ status: DiagnosticsStatusSnapshot; events: DiagnosticEventItem[] }> {
  await flushDiagnosticsQueue(true);
  if (Capacitor.isNativePlatform()) {
    const nativeRes = await readNativeDiagnosticsEvents(limit);
    if (nativeRes) {
      return {
        status: nativeRes.status,
        events: nativeRes.events.map((e) => ({
          ts: e.ts,
          level: e.level,
          source: e.source,
          event: e.event,
          detail: e.detail,
        })),
      };
    }
  }
  const status = getWebStatusSnapshot();
  const lines = readWebLines();
  const start = Math.max(0, lines.length - Math.max(1, limit));
  const events: DiagnosticEventItem[] = [];
  for (let i = lines.length - 1; i >= start; i--) {
    events.push(parseWebLine(lines[i]));
  }
  return { status, events };
}

export async function clearDiagnosticsEvents(): Promise<DiagnosticsStatusSnapshot> {
  pendingQueue = [];
  if (flushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (Capacitor.isNativePlatform()) {
    const nativeStatus = await clearNativeDiagnosticsLog();
    if (nativeStatus) return nativeStatus;
  }
  try {
    window.localStorage.removeItem(LOCAL_STORAGE_LOG_KEY);
  } catch {
    // Ignore storage removal errors
  }
  return getWebStatusSnapshot();
}

export async function flushDiagnosticsQueue(flushNow = false): Promise<void> {
  if (flushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (pendingQueue.length === 0 || flushing) return;
  const batch = pendingQueue.splice(0, 100);
  if (!memoryEnabled) return;

  flushing = true;
  try {
    if (Capacitor.isNativePlatform()) {
      await appendNativeDiagnosticsEvents(batch, flushNow);
    } else {
      const existing = readWebLines();
      const added = batch.map(formatLineForWebBuffer);
      writeWebLines([...existing, ...added]);
    }
  } finally {
    flushing = false;
    if (pendingQueue.length > 0 && memoryEnabled) {
      scheduleQueueFlush();
    }
  }
}

function scheduleQueueFlush(): void {
  if (flushTimer !== null || typeof window === 'undefined') return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushDiagnosticsQueue(false);
  }, 2500);
}

export function recordDiagnosticEvent(
  level: DiagnosticLevel,
  source: DiagnosticSource,
  event: string,
  detailFields?: Record<string, string | number | boolean | null | undefined>,
  flushNow = false
): void {
  if (!memoryEnabled) return;
  const payload: NativeDiagnosticsAppendEventPayload = {
    ts: new Date().toISOString(),
    level,
    source: sanitizeIdentifier(source, 'runtime', 24).toLowerCase(),
    event: sanitizeIdentifier(event, 'event', 48).toLowerCase(),
    detail: formatDiagnosticDetail(detailFields),
  };
  pendingQueue.push(payload);
  if (pendingQueue.length > 150) {
    pendingQueue = pendingQueue.slice(pendingQueue.length - 150);
  }
  if (flushNow || level === 'error' || pendingQueue.length >= 12) {
    void flushDiagnosticsQueue(flushNow || level === 'error');
  } else {
    scheduleQueueFlush();
  }
}

export function installGlobalErrorDiagnostics(): void {
  if (globalHooksInstalled || typeof window === 'undefined') return;
  globalHooksInstalled = true;

  window.addEventListener('error', (evt) => {
    if (!memoryEnabled) return;
    recordDiagnosticEvent(
      'error',
      'runtime',
      'js_error',
      {
        message: sanitizeDiagnosticText(evt?.message || 'Script error', 140),
        line: typeof evt?.lineno === 'number' ? evt.lineno : undefined,
      },
      true
    );
  });

  window.addEventListener('unhandledrejection', (evt) => {
    if (!memoryEnabled) return;
    const reason = evt?.reason;
    const rawMsg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
        ? reason
        : 'Unhandled promise rejection';
    recordDiagnosticEvent(
      'error',
      'runtime',
      'unhandled_rejection',
      {
        message: sanitizeDiagnosticText(rawMsg, 140),
      },
      true
    );
  });

  const handleLifecycleFlush = () => {
    if (!memoryEnabled) return;
    if (document.visibilityState === 'hidden') {
      void flushDiagnosticsQueue(true);
    }
  };
  document.addEventListener('visibilitychange', handleLifecycleFlush);
  window.addEventListener('pagehide', () => {
    void flushDiagnosticsQueue(true);
  });
}

export function consumeBootTransientOverlayReset(): boolean {
  if (typeof window === 'undefined') return false;
  let resetNeeded = false;
  try {
    if (window.AmbientHomeGuard?.consumeClearTransientOverlaysFlag?.()) {
      resetNeeded = true;
    }
  } catch {
    // Ignore native bridge flag lookup errors
  }
  try {
    if (window.sessionStorage.getItem(CLEAR_TRANSIENT_OVERLAYS_KEY) === '1') {
      window.sessionStorage.removeItem(CLEAR_TRANSIENT_OVERLAYS_KEY);
      resetNeeded = true;
    }
    if (window.localStorage.getItem(CLEAR_TRANSIENT_OVERLAYS_KEY) === '1') {
      window.localStorage.removeItem(CLEAR_TRANSIENT_OVERLAYS_KEY);
      resetNeeded = true;
    }
  } catch {
    // Ignore storage read errors
  }
  if (resetNeeded) {
    try {
      if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch {
      // Ignore history errors
    }
  }
  return resetNeeded;
}

export function prepareCleanReloadAfterFreeze(reason: string): { safeModeLimitReached: boolean } {
  if (typeof window === 'undefined') return { safeModeLimitReached: false };
  const now = Date.now();
  let recent: number[] = [];
  try {
    const raw =
      window.sessionStorage.getItem(WEB_FREEZE_RESTARTS_KEY) ??
      window.localStorage.getItem(WEB_FREEZE_RESTARTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        recent = parsed.filter(
          (ts): ts is number =>
            typeof ts === 'number' && Number.isFinite(ts) && now - ts <= 120_000
        );
      }
    }
  } catch {
    recent = [];
  }

  if (recent.length >= 2) {
    try {
      window.sessionStorage.removeItem(WEB_FREEZE_RESTARTS_KEY);
      window.localStorage.removeItem(WEB_FREEZE_RESTARTS_KEY);
    } catch {
      // Ignore cleanup errors
    }
    recordDiagnosticEvent('error', 'runtime', 'freeze_restart_limit', { reason }, true);
    return { safeModeLimitReached: true };
  }

  recent.push(now);
  try {
    const serialized = JSON.stringify(recent);
    window.sessionStorage.setItem(WEB_FREEZE_RESTARTS_KEY, serialized);
    window.localStorage.setItem(WEB_FREEZE_RESTARTS_KEY, serialized);
    window.sessionStorage.setItem(CLEAR_TRANSIENT_OVERLAYS_KEY, '1');
    window.localStorage.setItem(CLEAR_TRANSIENT_OVERLAYS_KEY, '1');
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  } catch {
    // Ignore storage errors
  }
  recordDiagnosticEvent('error', 'runtime', 'freeze_watchdog_restart', { reason }, true);
  return { safeModeLimitReached: false };
}

function getJsHeapMb(): number | undefined {
  try {
    const perfWithMem = performance as Performance & {
      memory?: { usedJSHeapSize?: number };
    };
    const used = perfWithMem.memory?.usedJSHeapSize;
    if (typeof used === 'number' && Number.isFinite(used) && used > 0) {
      return Math.round(used / (1024 * 1024));
    }
  } catch {
    // memory API unsupported
  }
  return undefined;
}

export function startForegroundFrameMonitor(
  getContext: () => ForegroundMonitorContext
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  let rafId: number | null = null;
  let lastTickMs = performance.now();
  let skipNextGapCheck = true;
  let isForeground = document.visibilityState === 'visible';

  const stopLoop = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const canRun = () =>
    memoryEnabled && isForeground && document.visibilityState === 'visible';

  const tick = (nowMs: number) => {
    rafId = null;
    if (!canRun()) {
      skipNextGapCheck = true;
      return;
    }
    const deltaMs = nowMs - lastTickMs;
    lastTickMs = nowMs;

    if (!skipNextGapCheck && deltaMs >= 1500) {
      const ctx = getContext();
      recordDiagnosticEvent(
        'warn',
        'runtime',
        'frame_stall',
        {
          stallMs: Math.round(deltaMs),
          screen: ctx.screen,
          modal: ctx.modal,
          albumTab: ctx.albumTab,
          tier: ctx.tier,
          poolCount: ctx.poolCount,
          localPhotos: ctx.localPhotoCount,
          interactive: ctx.interactiveActive,
          jsHeapMb: getJsHeapMb(),
        },
        deltaMs >= 2500
      );
    }
    skipNextGapCheck = false;
    rafId = window.requestAnimationFrame(tick);
  };

  const startLoop = () => {
    if (!canRun()) return;
    if (rafId !== null) return;
    lastTickMs = performance.now();
    skipNextGapCheck = true;
    rafId = window.requestAnimationFrame(tick);
  };

  const pauseMonitor = () => {
    isForeground = false;
    skipNextGapCheck = true;
    stopLoop();
  };

  const resumeMonitor = () => {
    isForeground = document.visibilityState === 'visible';
    if (isForeground) {
      startLoop();
    } else {
      skipNextGapCheck = true;
      stopLoop();
    }
  };

  const onEnabledChange = (enabled: boolean) => {
    if (enabled) {
      startLoop();
    } else {
      skipNextGapCheck = true;
      stopLoop();
    }
  };

  diagnosticsEnabledListeners.add(onEnabledChange);
  document.addEventListener('visibilitychange', resumeMonitor);
  window.addEventListener('pagehide', pauseMonitor);
  window.addEventListener('pageshow', resumeMonitor);
  window.addEventListener('tv-app-background', pauseMonitor);
  window.addEventListener('tv-app-foreground', resumeMonitor);
  window.addEventListener('blur', pauseMonitor);
  window.addEventListener('focus', resumeMonitor);
  startLoop();

  return () => {
    diagnosticsEnabledListeners.delete(onEnabledChange);
    document.removeEventListener('visibilitychange', resumeMonitor);
    window.removeEventListener('pagehide', pauseMonitor);
    window.removeEventListener('pageshow', resumeMonitor);
    window.removeEventListener('tv-app-background', pauseMonitor);
    window.removeEventListener('tv-app-foreground', resumeMonitor);
    window.removeEventListener('blur', pauseMonitor);
    window.removeEventListener('focus', resumeMonitor);
    stopLoop();
  };
}
