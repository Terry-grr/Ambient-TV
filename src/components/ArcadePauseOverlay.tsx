import React from 'react';

export interface PauseMenuOption {
  id: 'continue' | 'change-avatar' | 'restart' | 'save-exit' | 'exit';
  label: string;
}

interface ArcadePauseOverlayProps {
  title: string;
  options: readonly PauseMenuOption[];
  focusedIndex: number;
  onSelect: (id: PauseMenuOption['id']) => void;
  onFocusIndex?: (idx: number) => void;
  hint?: string;
  headerExtra?: React.ReactNode;
}

/**
 * Lightweight, TV-friendly shared Pause overlay rendered inside any Arcade game frame.
 * Zero external assets, zero inline styles, zero heavy blur/filters.
 */
export const ArcadePauseOverlay: React.FC<ArcadePauseOverlayProps> = ({
  title,
  options,
  focusedIndex,
  onSelect,
  onFocusIndex,
  hint = 'Back to continue',
  headerExtra,
}) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title} paused`}
      className="absolute inset-0 z-30 flex items-center justify-center rounded-3xl bg-[#050608]/85 p-4"
      onClick={(e) => {
        e.stopPropagation();
      }}
    >
      <div className="flex w-full max-w-[340px] flex-col items-center gap-3.5 rounded-3xl border border-white/20 bg-[#0A0D13]/98 px-6 py-6 text-center text-white shadow-2xl">
        <div>
          <h3 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Paused
          </h3>
          <p className="mt-1 text-xs text-white/60 sm:text-sm">
            {title} · {hint}
          </p>
        </div>

        {headerExtra}

        <div className="flex w-full flex-col gap-2.5">
          {options.map((option, idx) => {
            const isFocused = focusedIndex === idx;
            const isContinue = option.id === 'continue';
            const isSaveExit = option.id === 'save-exit';
            return (
              <button
                key={option.id}
                type="button"
                tabIndex={-1}
                onFocus={() => onFocusIndex?.(idx)}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(option.id);
                }}
                className={`min-h-[48px] w-full rounded-2xl border px-5 text-base font-semibold transition-transform focus:outline-none sm:text-lg ${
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
                    : 'border-white/18 bg-white/[0.07] text-white/85'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
