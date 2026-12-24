import { CuratedCategory, WallpaperItem, WeatherTag } from '../types/launcher';
import { isSafeHttpUrl, sanitizeWallpaperImageUrl } from '../utils/urlValidation';
import {
  ensurePolyHavenCropResolved,
  getPolyHavenCropPreviewUrl,
  sanitizeWallpaperText,
} from '../utils/albumStorage';
import {
  isPolyHavenSphereRenderUrl,
  isValidEquirectangularSize,
  probeRemoteJpegDimensionsRange,
} from '../utils/equirectCrop';
import {
  buildWikimediaSafeSearchTerms,
  isExplicitOrUnsafeCandidate,
  isSearchQueryBlocked,
} from '../utils/contentSafetyFilter';
import {
  formatCaptureDate,
  isValidCoordinates,
  parseGpsCoordinate,
} from '../utils/photoMetadata';

export const WIDESCREEN_MIN_WIDTH = 1280;
export const WIDESCREEN_MIN_HEIGHT = 720;
export const WIDESCREEN_MIN_RATIO = 1.25;
export const WIDESCREEN_MAX_RATIO = 2.45;

export type SearchArchiveName =
  | 'Wikimedia Commons'
  | 'Openverse'
  | 'NASA Archive'
  | 'Cleveland Museum'
  | 'Art Institute of Chicago'
  | 'Poly Haven';

export const SEARCH_ARCHIVE_SOURCES: ReadonlyArray<{
  id: SearchArchiveName;
  label: string;
}> = [
  { id: 'Wikimedia Commons', label: 'Wikimedia Commons' },
  { id: 'Openverse', label: 'Openverse' },
  { id: 'Poly Haven', label: 'Poly Haven (CC0)' },
  { id: 'NASA Archive', label: 'NASA Archive' },
  { id: 'Cleveland Museum', label: 'Cleveland Museum' },
  { id: 'Art Institute of Chicago', label: 'Art Institute of Chicago' },
];

export interface SearchImageResult {
  id: string;
  title: string;
  creator: string;
  licenseLabel: string;
  imageUrl: string;
  previewUrl: string;
  sourceUrl: string;
  width: number;
  height: number;
  sourceName: SearchArchiveName;
  description?: string;
  latitude?: number;
  longitude?: number;
  takenAt?: string;
}

export interface SearchImagesResponse {
  results: SearchImageResult[];
  activeSources: SearchArchiveName[];
  failedSources: SearchArchiveName[];
}

export interface SearchWidescreenOptions {
  signal?: AbortSignal;
  probeConcurrency?: number;
}

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Search aborted', 'AbortError');
  }
  const err = new Error('Search aborted');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal
): Promise<R[]> {
  if (items.length === 0) return [];
  const safeLimit = Math.max(1, Math.min(limit, items.length));
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  const runners = Array.from({ length: safeLimit }, async () => {
    while (nextIdx < items.length) {
      throwIfAborted(signal);
      const current = nextIdx++;
      results[current] = await worker(items[current], current);
    }
  });

  await Promise.all(runners);
  return results;
}

/**
 * Ensures landscape orientation and >= 720 visible vertical pixels (1280x720 HD+)
 * when scaled with object-cover to a 16:9 TV screen.
 */
export function isWidescreenHdDimensions(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return false;
  if (width < WIDESCREEN_MIN_WIDTH || height < WIDESCREEN_MIN_HEIGHT) return false;
  const ratio = width / height;
  if (ratio < WIDESCREEN_MIN_RATIO || ratio > WIDESCREEN_MAX_RATIO) return false;
  const effective16x9Height = Math.min(height, Math.round((width * 9) / 16));
  return effective16x9Height >= WIDESCREEN_MIN_HEIGHT;
}

export function isFullHdWidescreenDimensions(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return false;
  if (width < 1920 || height < 1080) return false;
  const ratio = width / height;
  if (ratio < WIDESCREEN_MIN_RATIO || ratio > WIDESCREEN_MAX_RATIO) return false;
  const effective16x9Height = Math.min(height, Math.round((width * 9) / 16));
  return effective16x9Height >= 1080;
}

function stripHtml(input: string): string {
  return input
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePermissiveLicense(rawLicense: string): string | null {
  const clean = stripHtml(rawLicense);
  if (!clean) return null;
  const lower = clean.toLowerCase();
  if (
    /\b(nc|nd|non-commercial|noncommercial|no-derivatives|all rights reserved|fair use|non-free|restricted)\b/.test(
      lower
    ) ||
    (lower.includes('copyrighted') && !lower.includes('copyrighted free use'))
  ) {
    return null;
  }
  if (lower === 'cc0' || lower.includes('cc0 1.0') || lower.includes('cc-zero')) {
    return 'CC0';
  }
  if (
    lower.includes('public domain') ||
    lower === 'pd' ||
    lower === 'pdm' ||
    lower.startsWith('pd-') ||
    lower.includes('no known copyright')
  ) {
    return 'Public Domain';
  }
  if (/cc[\s-]*by[\s-]*sa/.test(lower)) {
    return clean.slice(0, 24);
  }
  if (/cc[\s-]*by/.test(lower)) {
    return clean.slice(0, 24);
  }
  if (lower.includes('gfdl')) {
    return 'GFDL';
  }
  return null;
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = 9500,
  signal?: AbortSignal
): Promise<unknown> {
  throwIfAborted(signal);
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

function probeImageDimensions(
  url: string,
  timeoutMs = 5500,
  signal?: AbortSignal
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined' || signal?.aborted) {
      resolve(null);
      return;
    }
    let settled = false;
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    const onAbort = () => done(null);
    const done = (dims: { width: number; height: number } | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      img.onload = null;
      img.onerror = null;
      img.removeAttribute('src');
      resolve(dims);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = window.setTimeout(() => done(null), timeoutMs);
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      done(w > 0 && h > 0 ? { width: w, height: h } : null);
    };
    img.onerror = () => done(null);
    img.src = url;
  });
}

function deriveWikimediaThumbWidth(thumbUrl: string, targetWidth: number): string {
  return thumbUrl.replace(/\/\d+px-([^/?#]+)(\?.*)?$/i, `/${targetWidth}px-$1`);
}

async function queryWikimediaArchive(
  gsrSearch: string,
  sourceLabel: SearchArchiveName,
  idPrefix: string,
  page = 1,
  limit = 28,
  signal?: AbortSignal
): Promise<SearchImageResult[]> {
  const offset = Math.max(0, page - 1) * limit;
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: gsrSearch,
    gsrnamespace: '6',
    gsrlimit: String(limit),
    gsroffset: String(offset),
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: '1920',
    format: 'json',
    origin: '*',
  });

  const data = (await fetchJsonWithTimeout(
    `https://commons.wikimedia.org/w/api.php?${params.toString()}`,
    9500,
    signal
  )) as {
    query?: {
      pages?: Record<
        string,
        {
          pageid: number;
          title: string;
          imageinfo?: Array<{
            url?: string;
            thumburl?: string;
            descriptionurl?: string;
            mime?: string;
            width?: number;
            height?: number;
            thumbwidth?: number;
            thumbheight?: number;
            extmetadata?: {
              Artist?: { value?: string };
              LicenseShortName?: { value?: string };
              Categories?: { value?: string };
              ImageDescription?: { value?: string };
              ObjectName?: { value?: string };
              GPSLatitude?: { value?: string | number };
              GPSLongitude?: { value?: string | number };
              DateTimeOriginal?: { value?: string };
            };
          }>;
        }
      >;
    };
  };

  const out: SearchImageResult[] = [];
  for (const page of Object.values(data?.query?.pages ?? {})) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    if (
      info.mime !== 'image/jpeg' &&
      info.mime !== 'image/webp' &&
      info.mime !== 'image/png'
    ) {
      continue;
    }

    const origW = Number(info.width || 0);
    const origH = Number(info.height || 0);
    if (!isWidescreenHdDimensions(origW, origH)) continue;

    const licenseLabel = normalizePermissiveLicense(
      info.extmetadata?.LicenseShortName?.value ?? ''
    );
    if (!licenseLabel) continue;

    const rawUrl = info.thumburl
      ? info.thumburl.split('?')[0]
      : info.url
      ? info.url.split('?')[0]
      : '';
    const safeImage = sanitizeWallpaperImageUrl(rawUrl.replace(/^http:\/\//i, 'https://'));
    if (!safeImage || !safeImage.startsWith('https://')) continue;

    const cleanTitle = sanitizeWallpaperText(
      stripHtml(page.title.replace(/^File:/, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ')),
      80
    );
    if (
      !cleanTitle ||
      /\b(chart|diagram|schematic|locator map|blank map|logo|icon|flag|coat of arms|signature|newspaper|scan of)\b/i.test(
        cleanTitle
      )
    ) {
      continue;
    }

    const metaArtist = sanitizeWallpaperText(
      stripHtml(info.extmetadata?.Artist?.value ?? ''),
      64
    );
    const creator =
      metaArtist ||
      (sourceLabel === 'Art Institute of Chicago'
        ? 'Art Institute of Chicago'
        : 'Wikimedia Commons Contributor');
    const fallbackSource = `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`;
    const safeSource =
      typeof info.descriptionurl === 'string' && isSafeHttpUrl(info.descriptionurl)
        ? info.descriptionurl
        : fallbackSource;

    if (
      isExplicitOrUnsafeCandidate({
        title: cleanTitle,
        url: safeImage,
        sourceUrl: safeSource,
        creator,
        sourceName: sourceLabel,
        categories: info.extmetadata?.Categories?.value,
        description: info.extmetadata?.ImageDescription?.value,
        objectName: info.extmetadata?.ObjectName?.value,
      })
    ) {
      continue;
    }

    const displayW = info.thumbwidth && info.thumbwidth >= WIDESCREEN_MIN_WIDTH
      ? info.thumbwidth
      : Math.min(origW, 1920);
    const displayH = info.thumbheight && info.thumbwidth && info.thumbwidth >= WIDESCREEN_MIN_WIDTH
      ? info.thumbheight
      : Math.round((displayW * origH) / origW);

    const rawDescription = sanitizeWallpaperText(
      stripHtml(info.extmetadata?.ImageDescription?.value ?? ''),
      320
    );
    const wmLat = parseGpsCoordinate(info.extmetadata?.GPSLatitude?.value);
    const wmLon = parseGpsCoordinate(info.extmetadata?.GPSLongitude?.value);
    const hasWmCoords = isValidCoordinates(wmLat, wmLon);
    const wmTakenAt = formatCaptureDate(
      stripHtml(info.extmetadata?.DateTimeOriginal?.value ?? '')
    );

    out.push({
      id: `${idPrefix}-${page.pageid}`,
      title: cleanTitle,
      creator,
      licenseLabel,
      imageUrl: safeImage,
      previewUrl: deriveWikimediaThumbWidth(safeImage, 480),
      sourceUrl: safeSource,
      width: displayW,
      height: displayH,
      sourceName: sourceLabel,
      ...(rawDescription ? { description: rawDescription } : {}),
      ...(hasWmCoords
        ? { latitude: Number(wmLat!.toFixed(6)), longitude: Number(wmLon!.toFixed(6)) }
        : {}),
      ...(wmTakenAt ? { takenAt: wmTakenAt } : {}),
    });
  }

  return out;
}

async function searchWikimediaCommons(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<SearchImageResult[]> {
  return queryWikimediaArchive(
    `${buildWikimediaSafeSearchTerms(query)} filetype:bitmap filew:>1279`,
    'Wikimedia Commons',
    'wm',
    page,
    28,
    signal
  );
}

async function searchOpenverse(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<SearchImageResult[]> {
  const params = new URLSearchParams({
    q: query,
    size: 'large',
    license: 'cc0,pdm,by,by-sa',
    page: String(Math.max(1, page)),
    page_size: '32',
    mature: 'false',
  });

  const data = (await fetchJsonWithTimeout(
    `https://api.openverse.org/v1/images/?${params.toString()}`,
    9500,
    signal
  )) as {
    results?: Array<{
      id?: string;
      title?: string;
      creator?: string;
      url?: string;
      thumbnail?: string;
      foreign_landing_url?: string;
      width?: number;
      height?: number;
      license?: string;
      license_version?: string;
      tags?: Array<{ name?: string }>;
    }>;
  };

  const out: SearchImageResult[] = [];
  for (const entry of data?.results ?? []) {
    if (!entry?.id || !entry?.url) continue;
    const width = Number(entry.width || 0);
    const height = Number(entry.height || 0);
    if (!isWidescreenHdDimensions(width, height)) continue;

    const safeImage = sanitizeWallpaperImageUrl(String(entry.url));
    if (!safeImage || !safeImage.startsWith('https://')) continue;

    const rawLic = `${entry.license || ''} ${entry.license_version || ''}`.trim();
    const licenseLabel =
      entry.license === 'cc0'
        ? 'CC0'
        : entry.license === 'pdm'
        ? 'Public Domain'
        : entry.license === 'by-sa'
        ? `CC BY-SA${entry.license_version ? ` ${entry.license_version}` : ''}`
        : entry.license === 'by'
        ? `CC BY${entry.license_version ? ` ${entry.license_version}` : ''}`
        : normalizePermissiveLicense(rawLic);
    if (!licenseLabel) continue;

    const safePreview =
      entry.thumbnail && isSafeHttpUrl(String(entry.thumbnail))
        ? String(entry.thumbnail)
        : safeImage;
    const safeSource =
      entry.foreign_landing_url && isSafeHttpUrl(String(entry.foreign_landing_url))
        ? String(entry.foreign_landing_url)
        : safeImage;

    const title = sanitizeWallpaperText(stripHtml(String(entry.title || 'Openverse Image')), 80) || 'Openverse Image';
    const creator = sanitizeWallpaperText(stripHtml(String(entry.creator || 'Openverse Contributor')), 64) || 'Openverse Contributor';
    const openverseTags = Array.isArray(entry.tags)
      ? entry.tags.map((t) => String(t?.name ?? '')).filter(Boolean)
      : [];

    if (
      isExplicitOrUnsafeCandidate({
        title,
        url: safeImage,
        sourceUrl: safeSource,
        creator,
        sourceName: 'Openverse',
        tags: openverseTags,
      })
    ) {
      continue;
    }

    const openverseTagSummary =
      openverseTags.length > 0
        ? sanitizeWallpaperText(
            `Tags: ${Array.from(new Set(openverseTags.map((t) => stripHtml(t).trim()).filter(Boolean)))
              .slice(0, 8)
              .join(', ')}`,
            200
          )
        : '';

    out.push({
      id: `ov-${entry.id}`,
      title,
      creator,
      licenseLabel,
      imageUrl: safeImage,
      previewUrl: safePreview,
      sourceUrl: safeSource,
      width,
      height,
      sourceName: 'Openverse',
      ...(openverseTagSummary ? { description: openverseTagSummary } : {}),
    });
  }

  return out;
}

async function searchClevelandMuseum(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<SearchImageResult[]> {
  const limit = 32;
  const skip = Math.max(0, page - 1) * limit;
  const res = (await fetchJsonWithTimeout(
    `https://openaccess-api.clevelandart.org/api/artworks/?has_image=1&cc0=1&q=${encodeURIComponent(
      query
    )}&skip=${skip}&limit=${limit}`,
    9500,
    signal
  )) as {
    data?: Array<{
      id: number | string;
      accession_number?: string;
      title?: string;
      url?: string;
      culture?: string[];
      type?: string;
      technique?: string;
      department?: string;
      creation_date?: string;
      description?: string;
      did_you_know?: string;
      wall_description?: string;
      creators?: Array<{ description?: string }>;
      images?: {
        web?: { url?: string; width?: number | string; height?: number | string };
        print?: { url?: string; width?: number | string; height?: number | string };
      };
    }>;
  };

  const out: SearchImageResult[] = [];
  for (const art of res?.data ?? []) {
    const web = art?.images?.web;
    const print = art?.images?.print;
    const printW = Number(print?.width || 0);
    const printH = Number(print?.height || 0);
    const webW = Number(web?.width || 0);
    const webH = Number(web?.height || 0);

    const usePrint = print?.url && isWidescreenHdDimensions(printW, printH);
    const useWeb = web?.url && isWidescreenHdDimensions(webW, webH);
    if (!usePrint && !useWeb) continue;

    const chosenUrl = usePrint ? String(print!.url) : String(web!.url);
    const safeImage = sanitizeWallpaperImageUrl(chosenUrl.replace(/^http:\/\//i, 'https://'));
    if (!safeImage || !safeImage.startsWith('https://')) continue;

    const safePreview =
      web?.url && isSafeHttpUrl(String(web.url))
        ? String(web.url).replace(/^http:\/\//i, 'https://')
        : safeImage;

    const fallbackSource = `https://www.clevelandart.org/art/${encodeURIComponent(
      String(art.accession_number || art.id)
    )}`;
    const safeSource =
      typeof art.url === 'string' && isSafeHttpUrl(art.url) ? art.url : fallbackSource;

    const title =
      sanitizeWallpaperText(stripHtml(String(art.title || 'Untitled Artwork')), 80) ||
      'Untitled Artwork';
    const creator =
      sanitizeWallpaperText(
        stripHtml(
          String(art.creators?.[0]?.description || art.culture?.[0] || 'Cleveland Museum of Art')
        ),
        64
      ) || 'Cleveland Museum of Art';

    const medium = [art.type, art.technique, art.department].filter(Boolean).join(' ');
    if (
      isExplicitOrUnsafeCandidate({
        title,
        url: safeImage,
        sourceUrl: safeSource,
        creator,
        sourceName: 'Cleveland Museum',
        medium,
      })
    ) {
      continue;
    }

    const cmaProse = sanitizeWallpaperText(
      stripHtml(String(art.description || art.wall_description || art.did_you_know || '')),
      320
    );
    const cmaFallbackMeta = sanitizeWallpaperText(
      stripHtml(
        [art.creation_date, art.culture?.[0], art.technique, art.department]
          .filter(Boolean)
          .join(' · ')
      ),
      220
    );
    const cmaDescription = cmaProse || cmaFallbackMeta;
    const cmaTakenAt = formatCaptureDate(stripHtml(String(art.creation_date || '')));

    out.push({
      id: `cma-${art.id}`,
      title,
      creator,
      licenseLabel: 'CC0',
      imageUrl: safeImage,
      previewUrl: safePreview,
      sourceUrl: safeSource,
      width: usePrint ? printW : webW,
      height: usePrint ? printH : webH,
      sourceName: 'Cleveland Museum',
      ...(cmaDescription ? { description: cmaDescription } : {}),
      ...(cmaTakenAt ? { takenAt: cmaTakenAt } : {}),
    });
  }

  return out;
}

async function searchArtInstituteChicagoFallback(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<SearchImageResult[]> {
  const results = await queryWikimediaArchive(
    `"Art Institute of Chicago" ${buildWikimediaSafeSearchTerms(query)} filetype:bitmap filew:>1279`,
    'Art Institute of Chicago',
    'artic-wm',
    page,
    24,
    signal
  );
  return results.filter(
    (item) =>
      !/\b(building exterior|entrance hall|gallery view|staircase|street view|plaque|museum sign)\b/i.test(
        item.title
      )
  );
}

async function searchArtInstituteChicago(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<SearchImageResult[]> {
  const params = new URLSearchParams({
    q: query,
    page: String(Math.max(1, page)),
    limit: '28',
    fields:
      'id,title,artist_display,image_id,thumbnail,artwork_type_title,medium_display,description,date_display,place_of_origin',
  });
  params.set('query[term][is_public_domain]', 'true');

  try {
    const data = (await fetchJsonWithTimeout(
      `https://api.artic.edu/api/v1/artworks/search?${params.toString()}`,
      5500,
      signal
    )) as {
      config?: { iiif_url?: string };
      data?: Array<{
        id: number;
        title?: string;
        artist_display?: string;
        image_id?: string;
        artwork_type_title?: string;
        medium_display?: string;
        description?: string;
        date_display?: string;
        place_of_origin?: string;
        thumbnail?: { width?: number; height?: number; alt_text?: string };
      }>;
    };

    const iiifBase =
      data?.config?.iiif_url && isSafeHttpUrl(data.config.iiif_url)
        ? data.config.iiif_url.replace(/\/+$/, '')
        : 'https://www.artic.edu/iiif/2';

    const out: SearchImageResult[] = [];
    for (const art of data?.data ?? []) {
      if (!art?.image_id) continue;
      const origW = Number(art.thumbnail?.width || 0);
      const origH = Number(art.thumbnail?.height || 0);
      if (!isWidescreenHdDimensions(origW, origH)) continue;

      const targetW = origW >= 1686 ? 1686 : origW;
      const targetH = Math.round((targetW * origH) / origW);
      const sizeSegment = origW >= 1686 ? '1686,' : 'full';
      const imageUrl = `${iiifBase}/${encodeURIComponent(art.image_id)}/full/${sizeSegment}/0/default.jpg`;
      const previewUrl = `${iiifBase}/${encodeURIComponent(art.image_id)}/full/600,/0/default.jpg`;

      const title =
        sanitizeWallpaperText(stripHtml(String(art.title || 'Untitled Artwork')), 80) ||
        'Untitled Artwork';
      const rawArtist = String(art.artist_display || '').split('\n')[0] || 'Art Institute of Chicago';
      const creator =
        sanitizeWallpaperText(stripHtml(rawArtist), 64) || 'Art Institute of Chicago';

      const sourceUrl = `https://www.artic.edu/artworks/${encodeURIComponent(String(art.id))}`;
      const medium = [art.artwork_type_title, art.medium_display].filter(Boolean).join(' ');
      if (
        isExplicitOrUnsafeCandidate({
          title,
          url: imageUrl,
          sourceUrl,
          creator,
          sourceName: 'Art Institute of Chicago',
          medium,
        })
      ) {
        continue;
      }

      const articProse = sanitizeWallpaperText(
        stripHtml(String(art.description || art.thumbnail?.alt_text || '')),
        320
      );
      const articFallbackMeta = sanitizeWallpaperText(
        stripHtml([art.date_display, art.place_of_origin, art.medium_display].filter(Boolean).join(' · ')),
        220
      );
      const articDescription = articProse || articFallbackMeta;
      const articTakenAt = formatCaptureDate(stripHtml(String(art.date_display || '')));

      out.push({
        id: `artic-${art.id}`,
        title,
        creator,
        licenseLabel: 'CC0',
        imageUrl,
        previewUrl,
        sourceUrl,
        width: targetW,
        height: targetH,
        sourceName: 'Art Institute of Chicago',
        ...(articDescription ? { description: articDescription } : {}),
        ...(articTakenAt ? { takenAt: articTakenAt } : {}),
      });
    }

    if (out.length > 0) {
      // Verify IIIF preview endpoint actually loads in <img> (artic.edu blocks hotlinks via Cloudflare/CORP)
      const firstDims = await probeImageDimensions(out[0].previewUrl, 3000, signal);
      if (firstDims && firstDims.width > 0) {
        return out;
      }
    }
  } catch {
    throwIfAborted(signal);
    // Fall through to Wikimedia Art Institute public-domain collection
  }

  return await searchArtInstituteChicagoFallback(query, page, signal);
}

async function searchNasaImages(
  query: string,
  page = 1,
  signal?: AbortSignal,
  probeConcurrency = 4
): Promise<SearchImageResult[]> {
  const safePage = Math.max(1, page);
  const data = (await fetchJsonWithTimeout(
    `https://images-api.nasa.gov/search?q=${encodeURIComponent(
      query
    )}&media_type=image&page=${safePage}&page_size=14`,
    9500,
    signal
  )) as {
    collection?: {
      items?: Array<{
        data?: Array<{
          nasa_id?: string;
          title?: string;
          center?: string;
          description?: string;
          date_created?: string;
          keywords?: string[];
        }>;
        links?: Array<{ href?: string; render?: string }>;
      }>;
    };
  };

  const candidates = (data?.collection?.items ?? []).slice(0, 14);
  const resolved = await runWithConcurrency(
    candidates,
    probeConcurrency,
    async (entry): Promise<SearchImageResult | null> => {
      throwIfAborted(signal);
      const meta = entry?.data?.[0];
      const thumb = entry?.links?.find((l) => l.render === 'image')?.href;
      if (!meta?.nasa_id || !meta?.title || !thumb) return null;

      const thumbHttps = sanitizeWallpaperImageUrl(
        String(thumb).replace(/^http:\/\//i, 'https://')
      );
      if (!thumbHttps || !thumbHttps.startsWith('https://')) return null;

      if (
        isExplicitOrUnsafeCandidate({
          title: meta.title,
          url: thumbHttps,
          sourceName: 'NASA Archive',
          description: meta.description,
          tags: Array.isArray(meta.keywords) ? meta.keywords : undefined,
        })
      ) {
        return null;
      }

      // NASA search returns ~thumb.jpg; try resolving ~large.jpg from the asset manifest
      let largeUrl = thumbHttps.replace(/~thumb(\.[a-z0-9]+)$/i, '~large$1');
      try {
        const assetData = (await fetchJsonWithTimeout(
          `https://images-api.nasa.gov/asset/${encodeURIComponent(meta.nasa_id)}`,
          5000,
          signal
        )) as {
          collection?: { items?: Array<{ href?: string }> };
        };
        const items = assetData?.collection?.items ?? [];
        const picked =
          items.find((i) => typeof i.href === 'string' && /~large\.(jpg|jpeg|png)$/i.test(i.href)) ??
          items.find((i) => typeof i.href === 'string' && /~medium\.(jpg|jpeg|png)$/i.test(i.href));
        if (picked?.href) {
          const safePicked = sanitizeWallpaperImageUrl(
            picked.href.replace(/^http:\/\//i, 'https://')
          );
          if (safePicked && safePicked.startsWith('https://')) {
            largeUrl = safePicked;
          }
        }
      } catch {
        throwIfAborted(signal);
        // Fallback to derived ~large.jpg URL and verify below
      }

      const dims = await probeImageDimensions(largeUrl, 5000, signal);
      if (!dims || !isWidescreenHdDimensions(dims.width, dims.height)) {
        return null;
      }

      const nasaDesc = sanitizeWallpaperText(stripHtml(String(meta.description || '')), 320);
      const nasaTakenAt = formatCaptureDate(meta.date_created);

      return {
        id: `nasa-${meta.nasa_id}`,
        title: sanitizeWallpaperText(stripHtml(String(meta.title)), 80) || 'NASA Archive Image',
        creator:
          sanitizeWallpaperText(
            stripHtml(meta.center ? `NASA · ${meta.center}` : 'NASA Image Archive'),
            64
          ) || 'NASA Image Archive',
        licenseLabel: 'Public Domain',
        imageUrl: largeUrl,
        previewUrl: thumbHttps,
        sourceUrl: `https://images.nasa.gov/details/${encodeURIComponent(meta.nasa_id)}`,
        width: dims.width,
        height: dims.height,
        sourceName: 'NASA Archive',
        ...(nasaDesc ? { description: nasaDesc } : {}),
        ...(nasaTakenAt ? { takenAt: nasaTakenAt } : {}),
      };
    },
    signal
  );

  return resolved.filter((item): item is SearchImageResult => item !== null);
}

interface PolyHavenAssetMeta {
  name?: string;
  categories?: string[];
  tags?: string[];
  authors?: Record<string, string>;
  backplates?: boolean;
  thumbnail_url?: string;
}

let polyHavenCatalogCache: Array<{ slug: string; meta: PolyHavenAssetMeta }> | null = null;
let polyHavenCatalogPromise: Promise<Array<{ slug: string; meta: PolyHavenAssetMeta }>> | null =
  null;

async function getPolyHavenHdriCatalog(): Promise<
  Array<{ slug: string; meta: PolyHavenAssetMeta }>
> {
  if (polyHavenCatalogCache) return polyHavenCatalogCache;
  if (!polyHavenCatalogPromise) {
    polyHavenCatalogPromise = fetchJsonWithTimeout(
      'https://api.polyhaven.com/assets?type=hdris',
      10000
    )
      .then((raw) => {
        if (!raw || typeof raw !== 'object') return [];
        const list = Object.entries(raw as Record<string, PolyHavenAssetMeta>).map(
          ([slug, meta]) => ({ slug, meta })
        );
        polyHavenCatalogCache = list;
        return list;
      })
      .catch((err) => {
        polyHavenCatalogPromise = null;
        throw err;
      });
  }
  return polyHavenCatalogPromise;
}

function formatPolyHavenAuthors(authors?: Record<string, string>): string {
  if (!authors || typeof authors !== 'object') return 'Poly Haven';
  const names = Object.keys(authors)
    .map((n) => sanitizeWallpaperText(n, 36))
    .filter(Boolean);
  if (names.length === 0) return 'Poly Haven';
  const joined = sanitizeWallpaperText(names.slice(0, 2).join(', '), 48);
  return joined ? `${joined} · Poly Haven` : 'Poly Haven';
}

const POLYHAVEN_MAX_SOURCE_BYTES = 28_000_000;

function collectPolyHavenBackplateUrls(node: unknown, depth = 0): string[] {
  if (!node || typeof node !== 'object' || depth > 5) return [];
  const obj = node as Record<string, unknown>;
  if (typeof obj.url === 'string') {
    const u = obj.url.trim();
    const size = typeof obj.size === 'number' ? obj.size : 0;
    if (
      /\.(jpe?g|webp|png)(\?.*)?$/i.test(u) &&
      (size === 0 || size <= POLYHAVEN_MAX_SOURCE_BYTES)
    ) {
      const safe = sanitizeWallpaperImageUrl(u.replace(/^http:\/\//i, 'https://'));
      return safe && safe.startsWith('https://') ? [safe] : [];
    }
    return [];
  }
  const preferredKeys = Object.keys(obj).sort((a, b) => {
    const score = (k: string) =>
      /pretty/i.test(k) ? 0 : /jpg|jpeg/i.test(k) ? 1 : /plain/i.test(k) ? 2 : 3;
    return score(a) - score(b);
  });
  const collected: string[] = [];
  for (const key of preferredKeys) {
    if (/^(raw|dng|cr2|arw|nef|exr|hdr|zip)$/i.test(key)) continue;
    collected.push(...collectPolyHavenBackplateUrls(obj[key], depth + 1));
    if (collected.length >= 6) break;
  }
  return collected;
}

interface PolyHavenFileNode {
  url?: string;
  size?: number;
}

async function resolvePolyHavenVisuals(
  slug: string,
  meta: PolyHavenAssetMeta,
  options?: { allowEquirectConversion?: boolean; signal?: AbortSignal; probeConcurrency?: number }
): Promise<SearchImageResult[]> {
  const signal = options?.signal;
  throwIfAborted(signal);
  const allowEquirectConversion = options?.allowEquirectConversion !== false;
  const probeConcurrency = options?.probeConcurrency ?? 3;
  const titleBase =
    sanitizeWallpaperText(String(meta.name || slug.replace(/_/g, ' ')), 72) || slug;
  const creator = formatPolyHavenAuthors(meta.authors);
  const sourceUrl = `https://polyhaven.com/a/${encodeURIComponent(slug)}`;

  const polyHavenSummary = sanitizeWallpaperText(
    Array.from(
      new Set([...(meta.categories ?? []), ...(meta.tags ?? [])].map((v) => v.trim()).filter(Boolean))
    )
      .slice(0, 8)
      .join(', '),
    200
  );
  const polyHavenDesc = polyHavenSummary ? `Tags: ${polyHavenSummary}` : '';

  const out: SearchImageResult[] = [];
  try {
    const files = (await fetchJsonWithTimeout(
      `https://api.polyhaven.com/files/${encodeURIComponent(slug)}`,
      6500,
      signal
    )) as {
      tonemapped?: PolyHavenFileNode;
      hdri?: Record<string, { tonemapped?: PolyHavenFileNode }>;
      backplates?: unknown;
    };

    // 1. Real flat DSLR camera backplates (require strict >= 1920x1080 landscape)
    if (files?.backplates) {
      const maxPlates = probeConcurrency <= 3 ? 2 : 3;
      const plateUrls = collectPolyHavenBackplateUrls(files.backplates).slice(0, maxPlates);
      const plateResults = await runWithConcurrency(
        plateUrls,
        Math.min(2, probeConcurrency),
        async (plateUrl, idx) => {
          const dims = await probeImageDimensions(plateUrl, 5500, signal);
          if (!dims || !isFullHdWidescreenDimensions(dims.width, dims.height)) return null;
          return {
            id: `ph-${slug}-bp-${idx}`,
            title:
              plateUrls.length > 1
                ? `${titleBase} (Backplate ${idx + 1})`
                : `${titleBase} (Backplate)`,
            creator,
            licenseLabel: 'CC0',
            imageUrl: plateUrl,
            previewUrl: plateUrl,
            sourceUrl,
            width: dims.width,
            height: dims.height,
            sourceName: 'Poly Haven' as const,
            ...(polyHavenDesc ? { description: polyHavenDesc } : {}),
          };
        },
        signal
      );
      for (const item of plateResults) {
        if (item) out.push(item);
      }
    }

    // 2. 8K 360-degree equirectangular tonemapped panorama -> rectilinear 1920x1080 crop
    // Never fall back to cdn.polyhaven.com/asset_img/primary or /thumbs (3D sphere renders).
    if (allowEquirectConversion && out.length === 0) {
      throwIfAborted(signal);
      const tmNode =
        files?.tonemapped ??
        files?.hdri?.['8k']?.tonemapped ??
        files?.hdri?.['4k']?.tonemapped;
      const rawTmUrl = typeof tmNode?.url === 'string' ? tmNode.url.trim() : '';
      const tmSize = typeof tmNode?.size === 'number' ? tmNode.size : 0;
      const safeTmUrl = sanitizeWallpaperImageUrl(rawTmUrl.replace(/^http:\/\//i, 'https://'));

      if (
        safeTmUrl &&
        safeTmUrl.startsWith('https://') &&
        !isPolyHavenSphereRenderUrl(safeTmUrl) &&
        (tmSize === 0 || tmSize <= POLYHAVEN_MAX_SOURCE_BYTES)
      ) {
        // Fast byte-range JPEG header gate rejects < 7680x3840 sources before full download
        const preDims = await probeRemoteJpegDimensionsRange(safeTmUrl, 4500);
        throwIfAborted(signal);
        if (!preDims || isValidEquirectangularSize(preDims.width, preDims.height)) {
          const cropRef = await ensurePolyHavenCropResolved(slug, safeTmUrl, signal);
          if (cropRef) {
            const preview = getPolyHavenCropPreviewUrl(slug) || cropRef;
            out.push({
              id: `ph-${slug}`,
              title: titleBase,
              creator,
              licenseLabel: 'CC0',
              imageUrl: cropRef,
              previewUrl: preview,
              sourceUrl,
              width: 1920,
              height: 1080,
              sourceName: 'Poly Haven',
              ...(polyHavenDesc ? { description: polyHavenDesc } : {}),
            });
          }
        }
      }
    }
  } catch {
    throwIfAborted(signal);
    // Exclude asset on metadata or decoding failure; never serve sphere renders
  }

  return out;
}

async function searchPolyHaven(
  query: string,
  page = 1,
  signal?: AbortSignal,
  probeConcurrency = 4
): Promise<SearchImageResult[]> {
  throwIfAborted(signal);
  const catalog = await getPolyHavenHdriCatalog();
  throwIfAborted(signal);
  const tokens = query
    .toLowerCase()
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];

  const allowIndoor = tokens.some((t) =>
    /^(indoor|studio|interior|room|loft|warehouse|workshop|hall|kitchen|garage)$/.test(t)
  );

  const scored: Array<{ slug: string; meta: PolyHavenAssetMeta; score: number }> = [];
  for (const entry of catalog) {
    const cats = (entry.meta.categories ?? []).map((c) => c.toLowerCase());
    if (!allowIndoor && (cats.includes('indoor') || cats.includes('studio'))) {
      continue;
    }
    if (
      isExplicitOrUnsafeCandidate({
        title: entry.meta.name ?? entry.slug,
        tags: [...cats, ...(entry.meta.tags ?? [])],
        sourceName: 'Poly Haven',
      })
    ) {
      continue;
    }
    const haystack = [
      entry.slug.replace(/_/g, ' '),
      entry.meta.name ?? '',
      ...cats,
      ...(entry.meta.tags ?? []),
    ]
      .join(' ')
      .toLowerCase();

    let hits = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) hits += 1;
    }
    if (hits === 0) continue;
    const bonus =
      (entry.meta.backplates ? 3.5 : 0) +
      (cats.includes('skies') || cats.includes('nature') || cats.includes('outdoor') ? 0.5 : 0);
    scored.push({ slug: entry.slug, meta: entry.meta, score: hits * 10 + bonus });
  }

  scored.sort((a, b) => b.score - a.score);
  const perPage = probeConcurrency <= 3 ? 4 : 6;
  const startIdx = Math.max(0, page - 1) * perPage;
  const top = scored.slice(startIdx, startIdx + perPage);
  if (top.length === 0) return [];

  // Limit heavy 8K panorama conversion to 1 on constrained devices, at most 2-3 otherwise
  let equirectBudget = probeConcurrency <= 3 ? 1 : 2;
  const planned = top.map((item) => ({
    item,
    allowEquirect: Boolean(item.meta.backplates) || equirectBudget-- > 0,
  }));

  const batches = await runWithConcurrency(
    planned,
    Math.min(2, probeConcurrency),
    ({ item, allowEquirect }) =>
      resolvePolyHavenVisuals(item.slug, item.meta, {
        allowEquirectConversion: allowEquirect,
        signal,
        probeConcurrency,
      }),
    signal
  );
  return batches.flat().slice(0, 10);
}

function inferPolyHavenWeatherTags(meta: PolyHavenAssetMeta): WeatherTag[] {
  const hay = [meta.name ?? '', ...(meta.categories ?? []), ...(meta.tags ?? [])]
    .join(' ')
    .toLowerCase();
  const tags = new Set<WeatherTag>();
  if (/\b(storm|stormy|thunder|lightning|dark)\b/.test(hay)) tags.add('stormy');
  if (/\b(rain|rainy|wet|puddle|drizzle)\b/.test(hay)) tags.add('rainy');
  if (/\b(snow|snowy|winter|frost|glacier|ice)\b/.test(hay)) tags.add('snowy');
  if (/\b(fog|foggy|mist|misty|haze|hazy)\b/.test(hay)) tags.add('foggy');
  if (/\b(overcast|cloudy|clouds|partly cloudy)\b/.test(hay)) tags.add('cloudy');
  if (/\b(clear|sunny|sun|sunrise|sunset|golden hour|midday|blue sky)\b/.test(hay)) {
    tags.add('clear');
  }
  return tags.size > 0 ? Array.from(tags) : ['none'];
}

export async function fetchPolyHavenCatalogItems(
  category: CuratedCategory,
  step: number
): Promise<WallpaperItem[]> {
  try {
    const catalog = await getPolyHavenHdriCatalog();
    const categoryKeywords: Partial<Record<CuratedCategory, string[]>> = {
      nature: ['nature', 'forest', 'meadow', 'grass', 'trees', 'autumn', 'green'],
      landscape: ['skies', 'outdoor', 'mountain', 'hill', 'desert', 'valley', 'sunset', 'sunrise'],
      seascapes: ['coast', 'beach', 'sea', 'ocean', 'water', 'harbor', 'lake', 'river'],
      space: ['night', 'stars', 'milky way', 'galaxy', 'moon'],
      architecture: ['urban', 'city', 'street', 'building', 'bridge', 'square', 'plaza'],
    };
    const needles = categoryKeywords[category];
    if (!needles) return [];

    const matches = catalog.filter(({ slug, meta }) => {
      const cats = (meta.categories ?? []).map((c) => c.toLowerCase());
      if (cats.includes('indoor') || cats.includes('studio')) return false;
      if (
        isExplicitOrUnsafeCandidate({
          title: meta.name ?? slug,
          tags: [...cats, ...(meta.tags ?? [])],
          sourceName: 'Poly Haven',
        })
      ) {
        return false;
      }
      const hay = [slug.replace(/_/g, ' '), meta.name ?? '', ...cats, ...(meta.tags ?? [])]
        .join(' ')
        .toLowerCase();
      return needles.some((kw) => hay.includes(kw));
    });

    matches.sort((a, b) => Number(Boolean(b.meta.backplates)) - Number(Boolean(a.meta.backplates)));

    if (matches.length === 0) return [];
    const offset = (step * 3) % matches.length;
    const picked: Array<{ slug: string; meta: PolyHavenAssetMeta }> = [];
    for (let i = 0; i < Math.min(3, matches.length); i += 1) {
      picked.push(matches[(offset + i) % matches.length]);
    }

    let equirectBudget = 2;
    const visuals = (
      await Promise.all(
        picked.map((entry) => {
          const allowEquirect = Boolean(entry.meta.backplates) || equirectBudget-- > 0;
          return resolvePolyHavenVisuals(entry.slug, entry.meta, {
            allowEquirectConversion: allowEquirect,
          });
        })
      )
    ).flat();

    const metaBySlug = new Map(picked.map((p) => [p.slug, p.meta]));
    return visuals.slice(0, 6).map((item) => {
      const rawSlug = item.id.replace(/^ph-/, '').replace(/-bp-\d+$/, '');
      const meta = metaBySlug.get(rawSlug);
      return {
        id: `ph-${category}-${item.id.replace(/^ph-/, '')}`,
        title: item.title,
        creator: `${item.creator} · CC0`,
        sourceUrl: item.sourceUrl,
        imageUrl: item.imageUrl,
        sourceType: 'curated',
        category,
        weatherTags: meta ? inferPolyHavenWeatherTags(meta) : ['none'],
        ...(item.description ? { description: item.description } : {}),
      };
    });
  } catch {
    return [];
  }
}

export async function searchWidescreenPublicImages(
  rawQuery: string,
  page = 1,
  selectedSources?: SearchArchiveName[],
  options?: SearchWidescreenOptions
): Promise<SearchImagesResponse> {
  const signal = options?.signal;
  throwIfAborted(signal);
  const probeConcurrency = Math.max(1, Math.min(8, options?.probeConcurrency ?? 4));
  const query = sanitizeWallpaperText(rawQuery, 100);
  if (!query || isSearchQueryBlocked(query)) {
    return { results: [], activeSources: [], failedSources: [] };
  }
  const safePage = Math.max(1, Math.floor(page));
  const allowedSet =
    selectedSources !== undefined ? new Set<SearchArchiveName>(selectedSources) : null;
  if (allowedSet && allowedSet.size === 0) {
    return { results: [], activeSources: [], failedSources: [] };
  }

  const allTasks: Array<{
    name: SearchArchiveName;
    run: () => Promise<SearchImageResult[]>;
  }> = [
    { name: 'Wikimedia Commons', run: () => searchWikimediaCommons(query, safePage, signal) },
    { name: 'Openverse', run: () => searchOpenverse(query, safePage, signal) },
    {
      name: 'Poly Haven',
      run: () => searchPolyHaven(query, safePage, signal, probeConcurrency),
    },
    {
      name: 'NASA Archive',
      run: () => searchNasaImages(query, safePage, signal, probeConcurrency),
    },
    { name: 'Cleveland Museum', run: () => searchClevelandMuseum(query, safePage, signal) },
    {
      name: 'Art Institute of Chicago',
      run: () => searchArtInstituteChicago(query, safePage, signal),
    },
  ];

  const tasks = allowedSet
    ? allTasks.filter((t) => allowedSet.has(t.name))
    : allTasks;

  const settled = await Promise.allSettled(tasks.map((t) => t.run()));
  throwIfAborted(signal);
  const activeSources: SearchArchiveName[] = [];
  const failedSources: SearchArchiveName[] = [];
  const buckets: SearchImageResult[][] = [];

  settled.forEach((result, idx) => {
    const name = tasks[idx].name;
    if (result.status === 'fulfilled') {
      activeSources.push(name);
      buckets.push(result.value);
    } else {
      failedSources.push(name);
    }
  });

  // Interleave across sources so photography, space, and open-access art mix evenly
  const seenUrls = new Set<string>();
  const merged: SearchImageResult[] = [];
  const maxLen = buckets.reduce((acc, b) => Math.max(acc, b.length), 0);

  for (let i = 0; i < maxLen; i += 1) {
    for (const bucket of buckets) {
      const item = bucket[i];
      if (!item) continue;
      if (seenUrls.has(item.imageUrl)) continue;
      seenUrls.add(item.imageUrl);
      merged.push(item);
      if (merged.length >= 48) {
        return { results: merged, activeSources, failedSources };
      }
    }
  }

  return { results: merged, activeSources, failedSources };
}
