import { WallpaperItem } from '../types/launcher';
import {
  formatCaptureDate,
  isValidCoordinates,
  parseGpsCoordinate,
  PhotoMetadata,
} from './photoMetadata';

const metadataCache = new Map<string, PhotoMetadata>();

function stripHtmlClean(raw: string, maxLen = 600): string {
  const cleaned = raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 6500,
  externalSignal?: AbortSignal
): Promise<unknown> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onAbort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

function extractNasaId(wallpaper: WallpaperItem): string | null {
  const urlMatch = wallpaper.sourceUrl?.match(/images\.nasa\.gov\/details\/([^/?#]+)/i);
  if (urlMatch?.[1]) {
    try {
      return decodeURIComponent(urlMatch[1]);
    } catch {
      return urlMatch[1];
    }
  }
  if (wallpaper.id.startsWith('nasa-')) {
    const parts = wallpaper.id.split('-');
    if (parts.length >= 3) {
      return parts.slice(2).join('-');
    }
  }
  return null;
}

function extractWikimediaFileTitle(sourceUrl: string): string | null {
  const match = sourceUrl.match(/commons\.wikimedia\.org\/wiki\/([^?#]+)/i);
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]);
    return /^File:/i.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function extractClevelandArtId(wallpaper: WallpaperItem): string | null {
  const match = wallpaper.sourceUrl?.match(/clevelandart\.org\/art\/([^/?#]+)/i);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  if (wallpaper.id.startsWith('cma-')) {
    const idPart = wallpaper.id.replace(/^cma-(?:[^-]+-)?/, '');
    if (/^\d+$/.test(idPart)) return idPart;
  }
  return null;
}

function extractArticId(wallpaper: WallpaperItem): string | null {
  const match = wallpaper.sourceUrl?.match(/artic\.edu\/artworks\/(\d+)/i);
  if (match?.[1]) return match[1];
  if (wallpaper.id.startsWith('artic-')) {
    const num = wallpaper.id.slice(6);
    if (/^\d+$/.test(num)) return num;
  }
  return null;
}

export function canFetchOnlineArtworkMetadata(wallpaper: WallpaperItem): boolean {
  if (wallpaper.sourceType === 'local-album') return false;
  const src = wallpaper.sourceUrl || '';
  return Boolean(
    extractNasaId(wallpaper) ||
      extractWikimediaFileTitle(src) ||
      extractClevelandArtId(wallpaper) ||
      extractArticId(wallpaper)
  );
}

/**
 * Fetches live artwork description, capture date, and GPS coordinates on demand
 * when a built-in/cached online image does not already carry metadata.
 */
export async function fetchOnlineArtworkMetadata(
  wallpaper: WallpaperItem,
  signal?: AbortSignal
): Promise<PhotoMetadata | null> {
  if (wallpaper.sourceType === 'local-album') return null;

  const cacheKey = wallpaper.sourceUrl || wallpaper.id;
  if (metadataCache.has(cacheKey)) {
    return metadataCache.get(cacheKey) ?? null;
  }

  let result: PhotoMetadata | null = null;

  // 1. NASA Image & Video Library
  const nasaId = extractNasaId(wallpaper);
  if (nasaId) {
    const data = (await fetchJsonWithTimeout(
      `https://images-api.nasa.gov/search?nasa_id=${encodeURIComponent(nasaId)}`,
      6500,
      signal
    )) as {
      collection?: {
        items?: Array<{
          data?: Array<{ description?: string; description_508?: string; date_created?: string; center?: string }>;
        }>;
      };
    } | null;
    const meta = data?.collection?.items?.[0]?.data?.[0];
    if (meta) {
      const desc = stripHtmlClean(String(meta.description || meta.description_508 || ''), 600);
      const takenAt = formatCaptureDate(meta.date_created);
      result = {
        ...(desc ? { description: desc } : {}),
        ...(takenAt ? { takenAt } : {}),
      };
    }
  }

  // 2. Wikimedia Commons
  if (!result) {
    const wmTitle = extractWikimediaFileTitle(wallpaper.sourceUrl || '');
    if (wmTitle) {
      const params = new URLSearchParams({
        action: 'query',
        titles: wmTitle,
        prop: 'imageinfo',
        iiprop: 'extmetadata',
        format: 'json',
        origin: '*',
      });
      const data = (await fetchJsonWithTimeout(
        `https://commons.wikimedia.org/w/api.php?${params.toString()}`,
        6500,
        signal
      )) as {
        query?: {
          pages?: Record<
            string,
            {
              imageinfo?: Array<{
                extmetadata?: {
                  ImageDescription?: { value?: string };
                  GPSLatitude?: { value?: string | number };
                  GPSLongitude?: { value?: string | number };
                  DateTimeOriginal?: { value?: string };
                };
              }>;
            }
          >;
        };
      } | null;
      const pages = Object.values(data?.query?.pages ?? {});
      const ext = pages[0]?.imageinfo?.[0]?.extmetadata;
      if (ext) {
        const desc = stripHtmlClean(ext.ImageDescription?.value ?? '', 600);
        const lat = parseGpsCoordinate(ext.GPSLatitude?.value);
        const lon = parseGpsCoordinate(ext.GPSLongitude?.value);
        const hasCoords = isValidCoordinates(lat, lon);
        const takenAt = formatCaptureDate(stripHtmlClean(ext.DateTimeOriginal?.value ?? '', 60));
        result = {
          ...(desc ? { description: desc } : {}),
          ...(hasCoords
            ? { latitude: Number(lat!.toFixed(6)), longitude: Number(lon!.toFixed(6)) }
            : {}),
          ...(takenAt ? { takenAt } : {}),
        };
      }
    }
  }

  // 3. Cleveland Museum of Art
  if (!result) {
    const cmaId = extractClevelandArtId(wallpaper);
    if (cmaId) {
      const data = (await fetchJsonWithTimeout(
        `https://openaccess-api.clevelandart.org/api/artworks/${encodeURIComponent(cmaId)}`,
        6500,
        signal
      )) as {
        data?: {
          description?: string;
          wall_description?: string;
          did_you_know?: string;
          creation_date?: string;
          culture?: string[];
          technique?: string;
          department?: string;
        };
      } | null;
      const art = data?.data;
      if (art) {
        const prose = stripHtmlClean(
          String(art.description || art.wall_description || art.did_you_know || ''),
          600
        );
        const fallback = stripHtmlClean(
          [art.creation_date, art.culture?.[0], art.technique, art.department]
            .filter(Boolean)
            .join(' · '),
          300
        );
        const desc = prose || fallback;
        const takenAt = formatCaptureDate(stripHtmlClean(String(art.creation_date || ''), 60));
        result = {
          ...(desc ? { description: desc } : {}),
          ...(takenAt ? { takenAt } : {}),
        };
      }
    }
  }

  // 4. Art Institute of Chicago
  if (!result) {
    const articId = extractArticId(wallpaper);
    if (articId) {
      const data = (await fetchJsonWithTimeout(
        `https://api.artic.edu/api/v1/artworks/${encodeURIComponent(
          articId
        )}?fields=description,thumbnail,date_display,place_of_origin,medium_display`,
        6500,
        signal
      )) as {
        data?: {
          description?: string;
          date_display?: string;
          place_of_origin?: string;
          medium_display?: string;
          thumbnail?: { alt_text?: string };
        };
      } | null;
      const art = data?.data;
      if (art) {
        const prose = stripHtmlClean(
          String(art.description || art.thumbnail?.alt_text || ''),
          600
        );
        const fallback = stripHtmlClean(
          [art.date_display, art.place_of_origin, art.medium_display]
            .filter(Boolean)
            .join(' · '),
          300
        );
        const desc = prose || fallback;
        const takenAt = formatCaptureDate(stripHtmlClean(String(art.date_display || ''), 60));
        result = {
          ...(desc ? { description: desc } : {}),
          ...(takenAt ? { takenAt } : {}),
        };
      }
    }
  }

  if (!signal?.aborted) {
    metadataCache.set(cacheKey, result ?? {});
  }
  return result;
}
