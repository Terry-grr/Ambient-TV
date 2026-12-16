import React, { useEffect, useRef, useState } from 'react';
import { Info, X } from 'lucide-react';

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
            <h4 className="font-semibold text-white">Why it still starts after long idle</h4>
            <p className="mt-1">
              This toggle keeps the screen awake only while Ambient TV Launcher stays active in
              the foreground. Android TV&apos;s built-in screensaver service is not disabled,
              so after extended inactivity or once OS power saving puts the launcher to sleep,
              the default screensaver can still launch.
            </p>
          </div>

          <div className="border-t border-white/10 pt-3">
            <h4 className="font-semibold text-white">
              Why the stock Ambient Mode menu doesn&apos;t work
            </h4>
            <p className="mt-1">
              Android TV&apos;s Settings &rarr; Ambient Mode menu is hardwired to internal
              services and Google-signed system permissions inside Google&apos;s stock launcher.
              A third-party launcher cannot impersonate that package or its signature, so
              disabling the stock launcher via ADB leaves the system Ambient Mode menu unable to
              open or load albums.
            </p>
          </div>

          <div className="border-t border-white/10 pt-3">
            <h4 className="font-semibold text-white">Built-in system &amp; ADB options</h4>
            <p className="mt-1">
              Android TV runs system-wide screensavers through its{' '}
              <span className="font-medium text-white">DreamService</span> framework. To update
              Google&apos;s Backdrop albums on an ADB setup, configure them from the Google Home
              app on your phone or temporarily re-enable the stock launcher with ADB, apply
              your choices, and disable it again. To disable the default screensaver globally or
              switch providers, update{' '}
              <span className="font-mono text-[11px] text-white/90">screensaver_enabled</span>{' '}
              or{' '}
              <span className="font-mono text-[11px] text-white/90">
                screensaver_components
              </span>{' '}
              over ADB.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 px-5 py-3">
          <span className="text-[11px] text-white/50">
            {isScrollable ? 'Use Up / Down to scroll text' : ''}
          </span>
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
