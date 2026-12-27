import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Info, X } from 'lucide-react';
import { openAndroidScreensaverSettings } from '../services/systemSettings';

interface StockAmbientInfoModalProps {
  closeBtnRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

export const StockAmbientInfoModal: React.FC<StockAmbientInfoModalProps> = ({
  closeBtnRef,
  onClose,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [isScrollable, setIsScrollable] = useState(false);
  const [settingsNote, setSettingsNote] = useState<string | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const updateScrollable = () => {
      const canScroll = el.scrollHeight > el.clientHeight + 2;
      setIsScrollable(canScroll);
    };

    updateScrollable();
    const raf = window.requestAnimationFrame(() => {
      updateScrollable();
      if (el.scrollHeight > el.clientHeight + 2) {
        el.focus({ preventScroll: true });
      } else {
        closeBtnRef.current?.focus({ preventScroll: true });
      }
    });

    const onResize = () => updateScrollable();
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [closeBtnRef]);

  const handleOpenScreensaverSettings = async () => {
    setSettingsNote(null);
    const result = await openAndroidScreensaverSettings();
    if (!result.launched) {
      setSettingsNote(
        result.reason === 'web-preview'
          ? 'Screen Saver settings can only be opened on an Android TV device.'
          : 'Could not open Screen Saver settings directly on this device.'
      );
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="About Stock Ambient Mode and System Screensaver"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="tv-surface flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/20 bg-[#10141E]/96 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Info size={17} className="shrink-0 text-white/85" />
            <h3 className="font-display truncate text-base font-semibold text-white">
              System Screensaver &amp; Ambient Mode
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close System Screensaver Info"
            className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div
          ref={scrollRef}
          tabIndex={0}
          data-tv-scroll-body="true"
          data-autofocus="true"
          aria-label="System Screensaver details"
          className="mx-2 my-1.5 min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain rounded-xl border border-transparent px-3 py-2.5 text-xs leading-relaxed text-white/75 focus:border-white/55 focus:bg-white/[0.03] focus:outline-none"
        >
          <div>
            <h4 className="font-semibold text-white">How Keep Screen Active works</h4>
            <p className="mt-1">
              When enabled, <span className="font-medium text-white">Prevent Stock On</span> holds
              Android&apos;s keep-screen-on window flag while Ambient TV Launcher stays in the
              foreground, so Android&apos;s built-in screensaver does not start over the launcher.
              Only your TV&apos;s own hardware auto-standby/energy timer—or leaving another app
              paused in the foreground—can still sleep the screen.
            </p>
          </div>

          <div className="border-t border-white/10 pt-3">
            <h4 className="font-semibold text-white">
              Why the stock Ambient Mode menu bounces back
            </h4>
            <p className="mt-1">
              Google TV&apos;s <span className="font-medium text-white">Settings &rarr; Ambient mode</span>{' '}
              menu is tied to Google&apos;s stock launcher/Backdrop permissions and can refuse to
              open or immediately return to the Settings menu when a third-party launcher is active
              or stock packages are disabled. Ambient TV does not block that menu—try{' '}
              <span className="font-medium text-white">Open Screen Saver Settings</span> below to
              jump directly to Android&apos;s underlying Screen Saver menu (where you can set{' '}
              <span className="font-medium text-white">When to start &rarr; Never</span> if your TV
              firmware exposes it).
            </p>
          </div>

          <div className="border-t border-white/10 pt-3">
            <h4 className="font-semibold text-white">Idle apps &amp; built-in screensaver diversion</h4>
            <p className="mt-1">
              When <span className="font-medium text-white">Prevent Stock On</span> is enabled and
              the <span className="font-medium text-white">Ambient TV Home Button</span>{' '}
              accessibility service is active, Android&apos;s idle screensaver trigger from other
              apps is automatically diverted into Ambient TV Mode. You can also select{' '}
              <span className="font-medium text-white">Ambient TV Mode</span> directly under{' '}
              <span className="font-medium text-white">Open Screen Saver Settings</span> if your
              TV firmware exposes it, or configure{' '}
              <span className="font-mono text-[11px] text-white/90">screensaver_components</span>{' '}
              over ADB.
            </p>
          </div>

          {settingsNote && (
            <div className="rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-xs text-white/80">
              {settingsNote}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-white/10 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleOpenScreensaverSettings()}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-medium text-white hover:bg-white/18"
            >
              <ExternalLink size={14} />
              <span>Open Screen Saver Settings</span>
            </button>
            {isScrollable && (
              <span className="text-[11px] text-white/50">Up / Down to scroll</span>
            )}
          </div>
          <button
            ref={closeBtnRef}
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
