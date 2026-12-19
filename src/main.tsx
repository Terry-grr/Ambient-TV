import React, { Component, ErrorInfo, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

import {
  installGlobalErrorDiagnostics,
  recordDiagnosticEvent,
  setDiagnosticsMemoryEnabled,
} from './services/diagnosticsLog';

interface AmbientHomeGuardBridge {
  notifyReactMounted?: () => void;
  notifyJsFallbackActive?: () => void;
  notifyDpadHandled?: () => void;
  notifyUiAlive?: (seq: number) => void;
  setUiActivityActive?: (active: boolean) => void;
  setGameModalActive?: (active: boolean) => void;
  consumeClearTransientOverlaysFlag?: () => boolean;
  setTextInputPassthrough?: (active: boolean) => void;
  openSystemSettings?: () => void;
  openHomeChooser?: () => void;
  reloadLauncher?: () => void;
}

declare global {
  interface Window {
    AmbientHomeGuard?: AmbientHomeGuardBridge;
    __AMBIENT_TV_MOUNTED__?: boolean;
    __notifyAmbientTvReady__?: () => void;
    __notifyAmbientTvFallback__?: () => void;
  }
}

try {
  const rawSettings = window.localStorage.getItem('ambient_tv_settings_v1');
  if (rawSettings) {
    const parsed = JSON.parse(rawSettings) as { troubleshootingLogEnabled?: unknown };
    setDiagnosticsMemoryEnabled(parsed?.troubleshootingLogEnabled === true);
  } else {
    setDiagnosticsMemoryEnabled(
      window.localStorage.getItem('ambient_tv_diagnostics_enabled_v1') === '1'
    );
  }
} catch {
  setDiagnosticsMemoryEnabled(false);
}
installGlobalErrorDiagnostics();

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class LauncherErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  private firstButtonRef = React.createRef<HTMLButtonElement>();

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error?.message || 'An unexpected error interrupted the launcher UI.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('LauncherErrorBoundary caught startup/runtime error:', error, info);
    recordDiagnosticEvent(
      'error',
      'ui',
      'react_error_boundary',
      {
        message: error?.message || 'Unknown React error',
      },
      true
    );
    window.__notifyAmbientTvFallback__?.();
  }

  componentDidUpdate(_prevProps: { children: ReactNode }, prevState: ErrorBoundaryState): void {
    if (!prevState.hasError && this.state.hasError) {
      this.firstButtonRef.current?.focus();
    }
  }

  private handleReload = () => {
    const guard = window.AmbientHomeGuard;
    if (guard?.reloadLauncher) {
      guard.reloadLauncher();
    } else {
      window.location.reload();
    }
  };

  private handleResetAndReload = () => {
    try {
      const keys = Object.keys(window.localStorage);
      for (const k of keys) {
        if (k.startsWith('ambient_tv_')) {
          window.localStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore storage failures
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const guard = window.AmbientHomeGuard;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Launcher Recovery"
        className="fixed inset-0 flex items-center justify-center bg-[#050608] p-6 text-white"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          const container = e.currentTarget;
          const btns = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
          if (btns.length === 0) return;
          e.preventDefault();
          const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
          const nextIdx =
            e.key === 'ArrowDown'
              ? (idx + 1) % btns.length
              : (idx - 1 + btns.length) % btns.length;
          btns[nextIdx]?.focus();
        }}
      >
        <div className="w-full max-w-md rounded-3xl border border-white/15 bg-[#0E121B] p-7 text-center shadow-2xl">
          <h1 className="font-display text-lg font-semibold text-white">
            Ambient TV Launcher (Safe Mode)
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/70">
            The launcher recovered from a display error instead of closing your Home screen.
          </p>
          {this.state.errorMessage && (
            <p className="mt-2 truncate rounded-xl bg-black/40 px-3 py-1.5 text-xs text-amber-200/90">
              {this.state.errorMessage}
            </p>
          )}
          <div className="mt-5 flex flex-col gap-2.5">
            <button
              ref={this.firstButtonRef}
              type="button"
              onClick={this.handleReload}
              className="min-h-[44px] w-full rounded-xl bg-white px-4 text-sm font-semibold text-[#050608]"
            >
              Retry Home Screen
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="min-h-[44px] w-full rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-medium text-white"
            >
              Reset Cached Settings &amp; Retry
            </button>
            {guard?.openSystemSettings && (
              <button
                type="button"
                onClick={() => guard.openSystemSettings?.()}
                className="min-h-[44px] w-full rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-medium text-white"
              >
                Open Android TV Settings
              </button>
            )}
            {guard?.openHomeChooser && (
              <button
                type="button"
                onClick={() => guard.openHomeChooser?.()}
                className="min-h-[44px] w-full rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-medium text-white"
              >
                Switch Default Home App
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <LauncherErrorBoundary>
    <App />
  </LauncherErrorBoundary>
);
