import React, { useEffect, useRef, useState } from 'react';
import { AnimationQuality, WallpaperItem } from '../types/launcher';
import {
  ensureLocalPhotoResolved,
  ensurePolyHavenCropResolved,
  isFullResLocalWallpaperLoaded,
  resolveWallpaperDisplayUrl,
  subscribeLocalPhotos,
  subscribePolyHavenCrops,
} from '../utils/albumStorage';
import {
  isPolyHavenCropRef,
  parsePolyHavenCropSlug,
} from '../utils/equirectCrop';
import { parseLocalPhotoId } from '../utils/albumStorage';

interface BackdropCanvasProps {
  wallpaper: WallpaperItem;
  nextWallpaper?: WallpaperItem | null;
  scrimOpacity: number;
  isAmbient: boolean;
  isVisible?: boolean;
  animationQuality?: AnimationQuality;
  fastTransition?: boolean;
  preloadDelayMs?: number;
  allowPreDecode?: boolean;
  onImageError: (wallpaperId: string) => void;
}

export const BackdropCanvas: React.FC<BackdropCanvasProps> = ({
  wallpaper,
  nextWallpaper = null,
  scrimOpacity,
  isAmbient,
  isVisible = true,
  animationQuality,
  fastTransition = false,
  preloadDelayMs = 280,
  allowPreDecode = true,
  onImageError,
}) => {
  const effectiveQuality: AnimationQuality =
    animationQuality ?? (fastTransition ? 'smooth' : 'polished');
  // In Ambient Mode, use TV-safe opacity-only fades rather than full-frame scale + transform layers
  const transitionQuality: AnimationQuality =
    isAmbient && effectiveQuality !== 'basic' ? 'smooth' : effectiveQuality;

  const [baseWallpaper, setBaseWallpaper] = useState<WallpaperItem>(wallpaper);
  const [incomingWallpaper, setIncomingWallpaper] = useState<WallpaperItem | null>(null);
  const [incomingVisible, setIncomingVisible] = useState(false);
  const [cropRevision, setCropRevision] = useState(0);

  const baseRef = useRef<WallpaperItem>(wallpaper);
  const incomingRef = useRef<WallpaperItem | null>(null);
  const incomingVisibleRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const onImageErrorRef = useRef(onImageError);
  onImageErrorRef.current = onImageError;

  useEffect(() => {
    const unsubCrops = subscribePolyHavenCrops(() => {
      setCropRevision((n) => n + 1);
    });
    const unsubLocal = subscribeLocalPhotos(() => {
      setCropRevision((n) => n + 1);
    });
    return () => {
      unsubCrops();
      unsubLocal();
    };
  }, []);

  // Self-heal active wallpaper if it references an unhydrated ph-crop:// or local-photo:// entry
  useEffect(() => {
    if (!isVisible) return;
    if (isFullResLocalWallpaperLoaded(wallpaper.imageUrl)) return;

    const localId = parseLocalPhotoId(wallpaper.imageUrl);
    if (localId) {
      let active = true;
      void ensureLocalPhotoResolved(localId).then((resolved) => {
        if (active && !resolved) {
          onImageErrorRef.current(wallpaper.id);
        }
      });
      return () => {
        active = false;
      };
    }

    if (!isPolyHavenCropRef(wallpaper.imageUrl)) return;
    const slug = parsePolyHavenCropSlug(wallpaper.imageUrl);
    if (!slug) {
      onImageErrorRef.current(wallpaper.id);
      return;
    }
    let active = true;
    void ensurePolyHavenCropResolved(slug).then((resolved) => {
      if (active && !resolved) {
        onImageErrorRef.current(wallpaper.id);
      }
    });
    return () => {
      active = false;
    };
  }, [isVisible, wallpaper.id, wallpaper.imageUrl, cropRevision]);

  useEffect(() => {
    baseRef.current = baseWallpaper;
  }, [baseWallpaper]);

  useEffect(() => {
    incomingRef.current = incomingWallpaper;
    incomingVisibleRef.current = incomingVisible;
  }, [incomingWallpaper, incomingVisible]);

  // Drop active transition & incoming texture layer whenever the launcher moves to background
  useEffect(() => {
    if (isVisible) return;
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    setBaseWallpaper(wallpaper);
    baseRef.current = wallpaper;
    setIncomingWallpaper(null);
    setIncomingVisible(false);
  }, [isVisible, wallpaper]);

  useEffect(() => {
    if (!isVisible) return;
    if (wallpaper.id === baseRef.current.id && !incomingRef.current) {
      return;
    }

    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }

    // If user cycles rapidly mid-crossfade, keep the visible incoming artwork as the new base
    if (incomingRef.current && incomingVisibleRef.current) {
      setBaseWallpaper(incomingRef.current);
      baseRef.current = incomingRef.current;
    }

    if (wallpaper.id === baseRef.current.id) {
      setIncomingWallpaper(null);
      setIncomingVisible(false);
      return;
    }

    const displayUrl = resolveWallpaperDisplayUrl(wallpaper.imageUrl);
    if (!displayUrl) {
      if (!isPolyHavenCropRef(wallpaper.imageUrl)) {
        onImageErrorRef.current(wallpaper.id);
      }
      return;
    }

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;

    const loader = new Image();
    loader.referrerPolicy = 'no-referrer';

    const revealIncoming = () => {
      if (cancelled) return;
      if (transitionQuality === 'basic') {
        setBaseWallpaper(wallpaper);
        setIncomingWallpaper(null);
        setIncomingVisible(false);
        return;
      }

      setIncomingWallpaper(wallpaper);
      setIncomingVisible(false);

      const settleDelayMs = transitionQuality === 'smooth' ? 460 : 1020;

      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          if (cancelled) return;
          setIncomingVisible(true);
          settleTimerRef.current = window.setTimeout(() => {
            if (cancelled) return;
            setBaseWallpaper(wallpaper);
            setIncomingWallpaper(null);
            setIncomingVisible(false);
          }, settleDelayMs);
        });
      });
    };

    loader.onload = () => {
      if (cancelled) return;
      if (allowPreDecode && typeof loader.decode === 'function') {
        loader.decode().then(revealIncoming, revealIncoming);
      } else {
        revealIncoming();
      }
    };

    loader.onerror = () => {
      if (cancelled) return;
      onImageErrorRef.current(wallpaper.id);
    };

    loader.src = displayUrl;

    return () => {
      cancelled = true;
      loader.onload = null;
      loader.onerror = null;
      loader.src = '';
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, [isVisible, wallpaper, transitionQuality, cropRevision, allowPreDecode]);

  // Lazy preload strictly the next wallpaper once the current backdrop is settled and visible
  useEffect(() => {
    if (
      !isVisible ||
      !nextWallpaper ||
      nextWallpaper.id === wallpaper.id ||
      incomingWallpaper !== null
    ) {
      return;
    }

    let cancelled = false;
    let preload: HTMLImageElement | null = null;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const nextLocalId = parseLocalPhotoId(nextWallpaper.imageUrl);
      if (nextLocalId && !isFullResLocalWallpaperLoaded(nextWallpaper.imageUrl)) {
        void ensureLocalPhotoResolved(nextLocalId);
        return;
      }
      if (isPolyHavenCropRef(nextWallpaper.imageUrl) && !isFullResLocalWallpaperLoaded(nextWallpaper.imageUrl)) {
        const slug = parsePolyHavenCropSlug(nextWallpaper.imageUrl);
        if (slug) {
          void ensurePolyHavenCropResolved(slug);
        }
        return;
      }
      const nextDisplayUrl = resolveWallpaperDisplayUrl(nextWallpaper.imageUrl);
      if (!nextDisplayUrl) return;
      preload = new Image();
      preload.referrerPolicy = 'no-referrer';
      preload.decoding = 'async';
      preload.src = nextDisplayUrl;
    }, preloadDelayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (preload) {
        preload.src = '';
        preload = null;
      }
    };
  }, [isVisible, nextWallpaper, wallpaper.id, incomingWallpaper, cropRevision, preloadDelayMs]);

  const baseDisplayUrl = resolveWallpaperDisplayUrl(baseWallpaper.imageUrl);
  const incomingDisplayUrl = incomingWallpaper
    ? resolveWallpaperDisplayUrl(incomingWallpaper.imageUrl)
    : '';

  const incomingCrop = incomingWallpaper?.cropScale ?? 1;
  const incomingScale =
    !isAmbient &&
    (transitionQuality === 'polished' || transitionQuality === 'fluid') &&
    !incomingVisible
      ? incomingCrop * 1.024
      : incomingCrop;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#07080A]">
      {/* Outgoing / Base Wallpaper Layer (remains at 100% underneath during crossfade) */}
      {isVisible && baseDisplayUrl && (
        <img
          key={`base-${baseWallpaper.id}`}
          src={baseDisplayUrl}
          alt={baseWallpaper.title}
          referrerPolicy="no-referrer"
          onError={() => onImageError(baseWallpaper.id)}
          style={
            baseWallpaper.cropScale
              ? { transform: `scale(${baseWallpaper.cropScale})` }
              : undefined
          }
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {/* Overlapping Incoming Wallpaper Layer (opacity-only in Ambient Mode for TV GPU safety) */}
      {isVisible && incomingWallpaper && incomingDisplayUrl && (
        <img
          key={`in-${incomingWallpaper.id}`}
          src={incomingDisplayUrl}
          alt={incomingWallpaper.title}
          referrerPolicy="no-referrer"
          style={{
            opacity: incomingVisible ? 1 : 0,
            transform:
              incomingScale !== 1 ? `scale(${incomingScale})` : undefined,
            transition:
              transitionQuality === 'basic'
                ? 'none'
                : transitionQuality === 'smooth'
                ? 'opacity 420ms ease-out'
                : 'opacity 950ms cubic-bezier(0.22, 1, 0.36, 1), transform 1100ms cubic-bezier(0.16, 1, 0.36, 1)',
          }}
          className={`absolute inset-0 h-full w-full object-cover ${
            isAmbient ? 'will-change-[opacity]' : 'will-change-[opacity,transform]'
          }`}
        />
      )}

      {/* Measured Scrim for WCAG AA Contrast on Clock, Weather & Dock */}
      <div
        className={`absolute inset-0 ${
          transitionQuality === 'basic'
            ? ''
            : transitionQuality === 'smooth'
            ? 'transition-opacity duration-300'
            : 'transition-opacity duration-700'
        }`}
        style={{
          opacity: isAmbient ? 0.22 : scrimOpacity,
          background:
            'linear-gradient(180deg, rgba(6,8,12,0.72) 0%, rgba(6,8,12,0.12) 34%, rgba(6,8,12,0.18) 60%, rgba(6,8,12,0.88) 100%)',
        }}
      />
    </div>
  );
};
