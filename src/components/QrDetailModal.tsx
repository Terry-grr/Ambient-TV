import React from 'react';
import { ExternalLink, X } from 'lucide-react';
import { WallpaperItem } from '../types/launcher';
import { isSafeHttpUrl } from '../utils/urlValidation';
import { QrCodeSvg } from './QrCodeSvg';

interface QrDetailModalProps {
  wallpaper: WallpaperItem;
  onClose: () => void;
}

export const QrDetailModal: React.FC<QrDetailModalProps> = ({
  wallpaper,
  onClose,
}) => {
  const isHttp = isSafeHttpUrl(wallpaper.sourceUrl);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Background Artwork Details"
    >
      <div className="tv-surface max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-white/15 bg-[#10131C]/95 p-4 text-center shadow-2xl backdrop-blur-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-white/55">Artwork Details</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close artwork details"
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>
        <div className="mx-auto mt-1.5 flex justify-center">
          <QrCodeSvg value={wallpaper.sourceUrl} size={172} />
        </div>
        <h3 className="font-display mt-3 text-lg font-semibold text-white">
          {wallpaper.title}
        </h3>
        {(wallpaper.creator || wallpaper.album) && (
          <p className="mt-1 text-sm text-white/70">
            {wallpaper.creator}
            {wallpaper.album
              ? `${wallpaper.creator ? ' · ' : ''}Album: ${wallpaper.album}`
              : ''}
          </p>
        )}
        <p className="mt-1.5 break-all text-xs text-white/45">{wallpaper.sourceUrl}</p>
        {isHttp && (
          <a
            href={wallpaper.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-[#07080A] hover:bg-white/90"
          >
            <span>Open Source Page</span>
            <ExternalLink size={14} />
          </a>
        )}
      </div>
    </div>
  );
};
