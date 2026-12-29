import { CURATED_WALLPAPERS } from '../data/defaults';
import { CuratedCategory, WallpaperItem, WeatherTag } from '../types/launcher';
import { isSafeHttpUrl, sanitizeWallpaperImageUrl } from '../utils/urlValidation';
import {
  buildWikimediaSafeSearchTerms,
  isExplicitOrUnsafeCandidate,
} from '../utils/contentSafetyFilter';
import {
  fetchPolyHavenCatalogItems,
  normalizePermissiveLicense,
} from './imageSearchService';
import { clearNativeImageCache } from './systemSettings';
import { deletePolyHavenCrop } from '../utils/albumStorage';
import {
  isPolyHavenCropRef,
  isPolyHavenSphereRenderUrl,
} from '../utils/equirectCrop';
import {
  formatCaptureDate,
  isValidCoordinates,
  parseGpsCoordinate,
} from '../utils/photoMetadata';
import {
  filterOutBlurryNewWallpapers,
  SharpnessLevel,
} from '../utils/imageSharpness';
import {
  ArchivePullSourceId,
  getDuplicateMatchKeys,
} from '../utils/wallpaperSource';

const REMOTE_CACHE_KEY = 'ambient_tv_remote_catalog_v2';
const PURGED_LINKS_KEY = 'ambient_tv_purged_links_v1';

let seedCuratedWallpapersCache: WallpaperItem[] = [];
let seedCatalogLoadPromise: Promise<WallpaperItem[]> | null = null;

const BUILTIN_CURATED_IDS = new Set<string>(
  CURATED_WALLPAPERS.map((item) => item.id)
);

export async function ensureSeedCatalogLoaded(): Promise<WallpaperItem[]> {
  if (seedCuratedWallpapersCache.length > 0) {
    return loadMergedCuratedCatalog();
  }
  if (!seedCatalogLoadPromise) {
    seedCatalogLoadPromise = import('../data/seedCatalog.json')
      .then((mod): WallpaperItem[] => {
        const raw = (mod?.default ?? mod) as WallpaperItem[];
        const list: WallpaperItem[] = Array.isArray(raw)
          ? raw.map((item) => ({
              ...item,
              sourceType: 'curated' as const,
              weatherTags:
                item.weatherTags && item.weatherTags.length > 0
                  ? (item.weatherTags as WeatherTag[])
                  : (['none'] as WeatherTag[]),
            }))
          : [];
        seedCuratedWallpapersCache = list;
        for (const item of list) {
          if (item?.id) BUILTIN_CURATED_IDS.add(item.id);
        }
        return list;
      })
      .catch((): WallpaperItem[] => []);
  }
  await seedCatalogLoadPromise;
  return loadMergedCuratedCatalog();
}

export function isBuiltinCuratedWallpaperId(id: string): boolean {
  return BUILTIN_CURATED_IDS.has(id);
}

let pendingRemoteCacheWrite: WallpaperItem[] | null = null;
let remoteCacheWriteTimer: number | null = null;

function flushRemoteCacheWrite(): void {
  if (remoteCacheWriteTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(remoteCacheWriteTimer);
    remoteCacheWriteTimer = null;
  }
  if (!pendingRemoteCacheWrite) return;
  const items = pendingRemoteCacheWrite;
  pendingRemoteCacheWrite = null;
  try {
    const remoteOnly = items.filter((w) => w?.id && !BUILTIN_CURATED_IDS.has(w.id));
    if (remoteOnly.length === 0) {
      localStorage.removeItem(REMOTE_CACHE_KEY);
    } else {
      localStorage.setItem(REMOTE_CACHE_KEY, JSON.stringify(remoteOnly.slice(-420)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushRemoteCacheWrite);
}

function readRemoteCacheItems(): WallpaperItem[] {
  if (pendingRemoteCacheWrite) {
    return pendingRemoteCacheWrite;
  }
  try {
    const raw = localStorage.getItem(REMOTE_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as WallpaperItem[]).filter(
      (item) =>
        item &&
        !isPolyHavenSphereRenderUrl(item.imageUrl) &&
        !isExplicitOrUnsafeCandidate({
          title: item.title,
          url: item.imageUrl,
          sourceUrl: item.sourceUrl,
          creator: item.creator,
        })
    );
  } catch {
    return [];
  }
}

function writeRemoteCacheItems(items: WallpaperItem[]): void {
  pendingRemoteCacheWrite = items;
  if (typeof window === 'undefined') {
    flushRemoteCacheWrite();
    return;
  }
  if (remoteCacheWriteTimer !== null) {
    window.clearTimeout(remoteCacheWriteTimer);
  }
  remoteCacheWriteTimer = window.setTimeout(flushRemoteCacheWrite, 220);
}

function readPurgedLinks(): WallpaperItem[] {
  try {
    const raw = localStorage.getItem(PURGED_LINKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: WallpaperItem[] = [];
    const seen = new Set<string>();
    for (const entry of parsed as WallpaperItem[]) {
      if (!entry?.id || !entry?.imageUrl || seen.has(entry.id)) continue;
      if (BUILTIN_CURATED_IDS.has(entry.id)) continue;
      const safeImage = sanitizeWallpaperImageUrl(entry.imageUrl);
      if (!safeImage || isPolyHavenSphereRenderUrl(safeImage)) continue;
      if (
        isExplicitOrUnsafeCandidate({
          title: entry.title,
          url: safeImage,
          sourceUrl: entry.sourceUrl,
          creator: entry.creator,
        })
      ) {
        continue;
      }
      seen.add(entry.id);
      valid.push({
        id: entry.id,
        title: entry.title || 'Untitled',
        creator: entry.creator || 'Open Archive',
        sourceUrl: isSafeHttpUrl(entry.sourceUrl)
          ? entry.sourceUrl
          : 'https://commons.wikimedia.org/',
        imageUrl: safeImage,
        sourceType: 'curated',
        ...(entry.category ? { category: entry.category } : {}),
        weatherTags:
          entry.weatherTags && entry.weatherTags.length > 0
            ? entry.weatherTags
            : ['none'],
        ...(entry.description ? { description: entry.description } : {}),
        ...(typeof entry.latitude === 'number' ? { latitude: entry.latitude } : {}),
        ...(typeof entry.longitude === 'number' ? { longitude: entry.longitude } : {}),
        ...(entry.takenAt ? { takenAt: entry.takenAt } : {}),
      });
    }
    return valid;
  } catch {
    return [];
  }
}

function writePurgedLinks(items: WallpaperItem[]): void {
  try {
    if (items.length === 0) {
      localStorage.removeItem(PURGED_LINKS_KEY);
    } else {
      localStorage.setItem(PURGED_LINKS_KEY, JSON.stringify(items.slice(-420)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getPurgedCatalogLinksCount(): number {
  return readPurgedLinks().length;
}

export function getPurgedRemoteCatalogItems(): WallpaperItem[] {
  return readPurgedLinks();
}

export function purgeRemoteCatalogItems(purgedItems: WallpaperItem[]): WallpaperItem[] {
  const targets = purgedItems.filter((item) => item?.id && !BUILTIN_CURATED_IDS.has(item.id));
  if (targets.length === 0) {
    return loadMergedCuratedCatalog();
  }
  const targetIds = new Set(targets.map((item) => item.id));
  const currentRemote = readRemoteCacheItems();
  writeRemoteCacheItems(currentRemote.filter((item) => !targetIds.has(item.id)));

  const existingPurged = readPurgedLinks();
  const mergedPurgedMap = new Map<string, WallpaperItem>();
  for (const item of [...existingPurged, ...targets]) {
    if (!item?.id || BUILTIN_CURATED_IDS.has(item.id)) continue;
    mergedPurgedMap.set(item.id, {
      id: item.id,
      title: item.title,
      creator: item.creator,
      sourceUrl: item.sourceUrl,
      imageUrl: item.imageUrl,
      sourceType: 'curated',
      ...(item.category ? { category: item.category } : {}),
      weatherTags: item.weatherTags && item.weatherTags.length > 0 ? item.weatherTags : ['none'],
      ...(item.description ? { description: item.description } : {}),
      ...(typeof item.latitude === 'number' ? { latitude: item.latitude } : {}),
      ...(typeof item.longitude === 'number' ? { longitude: item.longitude } : {}),
      ...(item.takenAt ? { takenAt: item.takenAt } : {}),
    });
  }
  writePurgedLinks(Array.from(mergedPurgedMap.values()));
  return loadMergedCuratedCatalog();
}

export function restoreSelectedRemoteCatalogItems(idsToRestore: string[]): WallpaperItem[] {
  const restoreSet = new Set(idsToRestore);
  if (restoreSet.size === 0) {
    return loadMergedCuratedCatalog();
  }
  const purged = readPurgedLinks();
  const toRestore = purged.filter((item) => restoreSet.has(item.id));
  if (toRestore.length === 0) {
    return loadMergedCuratedCatalog();
  }
  const remainingPurged = purged.filter((item) => !restoreSet.has(item.id));

  const existingRemote = readRemoteCacheItems();
  const mergedMap = new Map<string, WallpaperItem>();
  for (const item of [...existingRemote, ...toRestore]) {
    if (!item?.id || BUILTIN_CURATED_IDS.has(item.id)) continue;
    if (!mergedMap.has(item.id)) {
      mergedMap.set(item.id, item);
    }
  }
  writeRemoteCacheItems(Array.from(mergedMap.values()));
  writePurgedLinks(remainingPurged);
  return loadMergedCuratedCatalog();
}

export function removePurgedRemoteCatalogItems(idsToRemove: string[]): void {
  const removeSet = new Set(idsToRemove);
  if (removeSet.size === 0) return;
  const purged = readPurgedLinks();
  for (const item of purged) {
    if (removeSet.has(item.id) && isPolyHavenCropRef(item.imageUrl)) {
      void deletePolyHavenCrop(item.imageUrl);
    }
  }
  writePurgedLinks(purged.filter((item) => !removeSet.has(item.id)));
}

export function restorePurgedRemoteCatalogItems(): WallpaperItem[] {
  const purged = readPurgedLinks();
  if (purged.length === 0) {
    return loadMergedCuratedCatalog();
  }
  return restoreSelectedRemoteCatalogItems(purged.map((item) => item.id));
}

export async function clearDeviceImageCaches(): Promise<void> {
  await clearNativeImageCache();
  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const names = await window.caches.keys();
      await Promise.all(names.map((name) => window.caches.delete(name)));
    }
  } catch {
    // Ignore browser cache API restrictions
  }
}

export function loadMergedCuratedCatalog(): WallpaperItem[] {
  const cached = readRemoteCacheItems();

  const seen = new Set<string>();
  const merged: WallpaperItem[] = [];

  for (const item of [...CURATED_WALLPAPERS, ...seedCuratedWallpapersCache, ...cached]) {
    if (!item?.id || !item?.imageUrl) continue;
    const safeImage = sanitizeWallpaperImageUrl(item.imageUrl);
    if (
      !safeImage ||
      isPolyHavenSphereRenderUrl(safeImage) ||
      seen.has(item.id) ||
      seen.has(safeImage)
    ) {
      continue;
    }
    const safeSource = isSafeHttpUrl(item.sourceUrl) ? item.sourceUrl : 'https://commons.wikimedia.org/';
    seen.add(item.id);
    seen.add(safeImage);
    merged.push({
      ...item,
      imageUrl: safeImage,
      sourceUrl: safeSource,
      sourceType: 'curated',
      weatherTags:
        item.weatherTags && item.weatherTags.length > 0 ? item.weatherTags : ['none'],
    });
  }

  return merged;
}

export function getEffectiveWeatherTags(
  item: WallpaperItem,
  overrides: Record<string, WeatherTag[]>
): WeatherTag[] {
  const overridden = overrides[item.id];
  if (overridden && overridden.length > 0) return overridden;
  if (item.weatherTags && item.weatherTags.length > 0) return item.weatherTags;
  return ['none'];
}

export function toggleItemWeatherTag(
  currentTags: WeatherTag[],
  clickedTag: WeatherTag
): WeatherTag[] {
  if (clickedTag === 'none') {
    return ['none'];
  }

  const specificOnly = currentTags.filter((t) => t !== 'none');
  const exists = specificOnly.includes(clickedTag);
  const next = exists
    ? specificOnly.filter((t) => t !== clickedTag)
    : [...specificOnly, clickedTag];

  return next.length > 0 ? next : ['none'];
}

export function filterWallpapersByWeather(
  items: WallpaperItem[],
  syncEnabled: boolean,
  activeWeatherTag: WeatherTag | null,
  overrides: Record<string, WeatherTag[]>
): { items: WallpaperItem[]; usedFallback: boolean } {
  if (!syncEnabled || !activeWeatherTag || activeWeatherTag === 'none') {
    return { items, usedFallback: false };
  }

  const matched = items.filter((item) => {
    const tags = getEffectiveWeatherTags(item, overrides);
    return tags.includes(activeWeatherTag) || tags.includes('none');
  });

  if (matched.length > 0) {
    return { items: matched, usedFallback: false };
  }

  const noneOnly = items.filter((item) =>
    getEffectiveWeatherTags(item, overrides).includes('none')
  );
  if (noneOnly.length > 0) {
    return { items: noneOnly, usedFallback: true };
  }

  return { items, usedFallback: true };
}

function stripHtml(input: string): string {
  return input
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferWeatherTags(title: string): WeatherTag[] {
  const t = title.toLowerCase();
  const tags = new Set<WeatherTag>();
  if (/\b(storm|stormy|thunder|lightning|cyclone|hurricane|tempest|gale|squall)\b/.test(t))
    tags.add('stormy');
  if (/\b(rain|rainy|drizzle|shower|monsoon|wet|downpour)\b/.test(t)) tags.add('rainy');
  if (/\b(snow|snowy|winter|blizzard|frost|glacier|iceberg|frozen|icicle)\b/.test(t))
    tags.add('snowy');
  if (/\b(fog|foggy|mist|misty|haze|hazy|vapor)\b/.test(t)) tags.add('foggy');
  if (/\b(cloud|clouds|cloudy|overcast|cumulus|nimbus)\b/.test(t)) tags.add('cloudy');
  if (/\b(sun|sunny|sunlit|sunset|sunrise|sunshine|clear sky|golden hour|noon)\b/.test(t))
    tags.add('clear');
  return tags.size > 0 ? Array.from(tags) : ['none'];
}

async function fetchNasaCategory(
  query: string,
  category: CuratedCategory,
  page: number
): Promise<WallpaperItem[]> {
  try {
    const res = await fetch(
      `https://images-api.nasa.gov/search?q=${encodeURIComponent(
        query
      )}&media_type=image&page_size=24&page=${page}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    const out: WallpaperItem[] = [];
    for (const entry of data?.collection?.items ?? []) {
      const meta = entry?.data?.[0];
      const thumb = entry?.links?.find((l: { render?: string }) => l.render === 'image')?.href;
      const safeImage = thumb
        ? sanitizeWallpaperImageUrl(String(thumb).replace(/^http:\/\//i, 'https://'))
        : null;
      if (!meta?.title || !meta?.nasa_id || !safeImage) continue;
      const sourceUrl = `https://images.nasa.gov/details/${encodeURIComponent(String(meta.nasa_id))}`;
      const title = stripHtml(String(meta.title)).slice(0, 90);
      const creator = `${stripHtml(
        meta.center ? `NASA · ${meta.center}` : 'NASA Archive'
      )} · Public Domain`;
      if (
        isExplicitOrUnsafeCandidate({
          title,
          url: safeImage,
          sourceUrl,
          creator,
          sourceName: 'NASA Archive',
          description: typeof meta.description === 'string' ? meta.description : undefined,
          tags: Array.isArray(meta.keywords) ? meta.keywords : undefined,
        })
      ) {
        continue;
      }
      const nasaDesc =
        typeof meta.description === 'string'
          ? stripHtml(meta.description).slice(0, 320).trim()
          : '';
      const nasaTakenAt = formatCaptureDate(
        typeof meta.date_created === 'string' ? meta.date_created : undefined
      );
      out.push({
        id: `nasa-${category}-${meta.nasa_id}`,
        title,
        creator,
        sourceUrl,
        imageUrl: safeImage,
        sourceType: 'curated',
        category,
        weatherTags: ['none'],
        ...(nasaDesc ? { description: nasaDesc } : {}),
        ...(nasaTakenAt ? { takenAt: nasaTakenAt } : {}),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchCmaCategory(
  query: string,
  category: CuratedCategory,
  skip: number,
  typeFilter = ''
): Promise<WallpaperItem[]> {
  try {
    const typeParam = typeFilter ? `&type=${encodeURIComponent(typeFilter)}` : '';
    const res = await fetch(
      `https://openaccess-api.clevelandart.org/api/artworks/?has_image=1&cc0=1${typeParam}&q=${encodeURIComponent(
        query
      )}&skip=${skip}&limit=40`
    );
    if (!res.ok) return [];
    const data = await res.json();
    const out: WallpaperItem[] = [];
    for (const art of data?.data ?? []) {
      const img = art?.images?.web;
      const safeImage = img?.url ? sanitizeWallpaperImageUrl(String(img.url)) : null;
      if (
        !safeImage ||
        Number(img.width) < 700 ||
        Number(img.width) < Number(img.height) * 1.05
      ) {
        continue;
      }
      const fallbackSource = `https://www.clevelandart.org/art/${encodeURIComponent(
        String(art.accession_number || art.id)
      )}`;
      const safeSource =
        typeof art.url === 'string' && isSafeHttpUrl(art.url) ? art.url : fallbackSource;
      const title = stripHtml(String(art.title || 'Untitled Work')).slice(0, 90);
      const baseCreator = stripHtml(
        String(art.creators?.[0]?.description || art.culture?.[0] || 'Cleveland Museum of Art')
      ).slice(0, 56);
      const creator = `${baseCreator} · CC0`;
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
      const cmaProse = stripHtml(
        String(art.description || art.wall_description || art.did_you_know || '')
      )
        .slice(0, 320)
        .trim();
      const cmaFallbackMeta = stripHtml(
        [art.creation_date, art.culture?.[0], art.technique, art.department]
          .filter(Boolean)
          .join(' · ')
      )
        .slice(0, 220)
        .trim();
      const cmaDescription = cmaProse || cmaFallbackMeta;
      const cmaTakenAt = formatCaptureDate(
        stripHtml(String(art.creation_date || ''))
      );
      out.push({
        id: `cma-${category}-${art.id}`,
        title,
        creator,
        sourceUrl: safeSource,
        imageUrl: safeImage,
        sourceType: 'curated',
        category,
        weatherTags: inferWeatherTags(title),
        ...(cmaDescription ? { description: cmaDescription } : {}),
        ...(cmaTakenAt ? { takenAt: cmaTakenAt } : {}),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchWmSearch(
  query: string,
  category: CuratedCategory,
  offset: number
): Promise<WallpaperItem[]> {
  try {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: buildWikimediaSafeSearchTerms(query),
      gsrnamespace: '6',
      gsrlimit: '30',
      gsroffset: String(offset),
      prop: 'imageinfo',
      iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: '1600',
      format: 'json',
      origin: '*',
    });
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
    if (!res.ok) return [];
    const data = await res.json();
    const out: WallpaperItem[] = [];
    for (const page of Object.values(data?.query?.pages ?? {}) as Array<{
      pageid: number;
      title: string;
      imageinfo?: Array<{
        thumburl?: string;
        descriptionurl?: string;
        mime?: string;
        width?: number;
        height?: number;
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
    }>) {
      const meta = page.imageinfo?.[0];
      if (!meta?.thumburl) continue;
      if (meta.mime !== 'image/jpeg' && meta.mime !== 'image/webp' && meta.mime !== 'image/png') {
        continue;
      }
      if (!meta.width || !meta.height || meta.width < 1280 || meta.height < 720) {
        continue;
      }
      const ratio = meta.width / meta.height;
      if (ratio < 1.25 || ratio > 2.45) continue;
      const licenseLabel = normalizePermissiveLicense(
        meta.extmetadata?.LicenseShortName?.value ?? ''
      );
      if (!licenseLabel) continue;
      const safeImage = sanitizeWallpaperImageUrl(meta.thumburl.split('?')[0]);
      if (!safeImage) continue;
      const cleanTitle = stripHtml(
        page.title.replace(/^File:/, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ')
      ).slice(0, 90);
      if (!cleanTitle || /chart|diagram|map|logo|icon|flag/i.test(cleanTitle)) continue;

      const metaArtist = stripHtml(meta.extmetadata?.Artist?.value ?? '');
      const baseCreator =
        metaArtist && metaArtist.length <= 50 ? metaArtist : 'Wikimedia Commons Archive';
      const creator = `${baseCreator} · ${licenseLabel}`;

      const fallbackSource = `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`;
      const safeSource =
        typeof meta.descriptionurl === 'string' && isSafeHttpUrl(meta.descriptionurl)
          ? meta.descriptionurl
          : fallbackSource;

      if (
        isExplicitOrUnsafeCandidate({
          title: cleanTitle,
          url: safeImage,
          sourceUrl: safeSource,
          creator,
          sourceName: 'Wikimedia Commons',
          categories: meta.extmetadata?.Categories?.value,
          description: meta.extmetadata?.ImageDescription?.value,
          objectName: meta.extmetadata?.ObjectName?.value,
        })
      ) {
        continue;
      }

      const wmDesc = stripHtml(meta.extmetadata?.ImageDescription?.value ?? '')
        .slice(0, 320)
        .trim();
      const wmLat = parseGpsCoordinate(meta.extmetadata?.GPSLatitude?.value);
      const wmLon = parseGpsCoordinate(meta.extmetadata?.GPSLongitude?.value);
      const hasWmCoords = isValidCoordinates(wmLat, wmLon);
      const wmTakenAt = formatCaptureDate(
        stripHtml(meta.extmetadata?.DateTimeOriginal?.value ?? '')
      );

      out.push({
        id: `wm-${category}-${page.pageid}`,
        title: cleanTitle,
        creator,
        sourceUrl: safeSource,
        imageUrl: safeImage,
        sourceType: 'curated',
        category,
        weatherTags: inferWeatherTags(cleanTitle),
        ...(wmDesc ? { description: wmDesc } : {}),
        ...(hasWmCoords
          ? { latitude: Number(wmLat!.toFixed(6)), longitude: Number(wmLon!.toFixed(6)) }
          : {}),
        ...(wmTakenAt ? { takenAt: wmTakenAt } : {}),
      });
    }
    return out;
  } catch {
    return [];
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const categoryPullCursor: Record<string, number> = {};

export interface CatalogRefreshResult {
  items: WallpaperItem[];
  addedCount: number;
  skippedBlurryCount: number;
  skippedDuplicateCount: number;
  uncheckedCount: number;
}

export async function refreshOpenArchiveCatalogWithStats(
  targetCategory?: CuratedCategory,
  stepDelayMs = 650,
  options?: {
    targetSource?: ArchivePullSourceId;
    sharpnessLevel?: SharpnessLevel;
  }
): Promise<CatalogRefreshResult> {
  await ensureSeedCatalogLoaded();
  const targetSource = options?.targetSource;
  const cursorKey = `${targetCategory ?? 'all'}:${targetSource ?? 'all'}`;
  const prevStep = categoryPullCursor[cursorKey] ?? 0;
  const step = prevStep;
  categoryPullCursor[cursorKey] = (prevStep + 1) % 6;

  const page = 1 + step;
  const offset = step * 25;

  const shouldFetch = (cat: CuratedCategory) =>
    !targetCategory || targetCategory === cat;
  const shouldFetchSource = (src: ArchivePullSourceId) =>
    !targetSource || targetSource === src;

  const fastBatches: Promise<WallpaperItem[]>[] = [];
  if (shouldFetchSource('nasa')) {
    if (shouldFetch('space')) fastBatches.push(fetchNasaCategory('nebula', 'space', page));
    if (shouldFetch('satellite')) {
      fastBatches.push(fetchNasaCategory('earth from space', 'satellite', page));
    }
  }
  if (shouldFetchSource('cleveland')) {
    if (shouldFetch('classical-art')) {
      fastBatches.push(fetchCmaCategory('landscape', 'classical-art', offset, 'Painting'));
    }
    if (shouldFetch('abstract-art')) {
      fastBatches.push(fetchCmaCategory('abstract', 'abstract-art', offset));
    }
    if (shouldFetch('ink-art')) {
      fastBatches.push(fetchCmaCategory('ink landscape', 'ink-art', offset));
    }
    if (shouldFetch('geometric')) {
      fastBatches.push(fetchCmaCategory('geometric', 'geometric', offset));
    }
  }
  if (shouldFetchSource('polyhaven')) {
    const polyHavenCats: CuratedCategory[] = [
      'nature',
      'landscape',
      'seascapes',
      'space',
      'architecture',
    ];
    for (const phCat of polyHavenCats) {
      if (shouldFetch(phCat)) {
        fastBatches.push(fetchPolyHavenCatalogItems(phCat, step));
      }
    }
  }

  const fastResults = await Promise.all(fastBatches);

  const wmItems: WallpaperItem[] = [];
  if (shouldFetchSource('wikimedia')) {
    const wmTargets: Array<[string, CuratedCategory]> = [
      ['filetype:bitmap forest waterfall', 'nature'],
      ['filetype:bitmap alpine mountain valley', 'landscape'],
      ['filetype:bitmap ocean sunset waves', 'seascapes'],
      ['filetype:bitmap wildlife national park', 'animals'],
      ['filetype:bitmap minimalist architecture', 'architecture'],
      ['filetype:bitmap geometric abstract pattern', 'geometric'],
    ];

    const selectedWmTargets = wmTargets.filter(([, cat]) => shouldFetch(cat));
    for (let i = 0; i < selectedWmTargets.length; i++) {
      const [q, cat] = selectedWmTargets[i];
      const batch = await fetchWmSearch(q, cat, offset);
      wmItems.push(...batch);
      if (i < selectedWmTargets.length - 1) {
        await wait(stepDelayMs);
      }
    }
  }

  const safeCandidates = [...fastResults.flat(), ...wmItems].filter(
    (item) =>
      !isExplicitOrUnsafeCandidate({
        title: item.title,
        url: item.imageUrl,
        sourceUrl: item.sourceUrl,
        creator: item.creator,
      })
  );

  // Deduplicate by ID and similar numbered filename against existing catalog + built-ins
  const existing = readRemoteCacheItems();
  const existingIds = new Set<string>(existing.map((i) => i.id).filter(Boolean));
  const seenNameKeys = new Set<string>();
  for (const item of loadMergedCuratedCatalog()) {
    for (const key of getDuplicateMatchKeys(item)) {
      seenNameKeys.add(key);
    }
  }

  const seenBatchIds = new Set<string>();
  const brandNewCandidates: WallpaperItem[] = [];
  const alreadyCachedUpdates: WallpaperItem[] = [];
  let skippedDuplicateCount = 0;

  for (const item of safeCandidates) {
    if (!item?.id || BUILTIN_CURATED_IDS.has(item.id)) continue;
    if (existingIds.has(item.id)) {
      alreadyCachedUpdates.push(item);
      continue;
    }
    if (seenBatchIds.has(item.id)) continue;
    seenBatchIds.add(item.id);

    const dupKeys = getDuplicateMatchKeys(item);
    if (dupKeys.some((k) => seenNameKeys.has(k))) {
      skippedDuplicateCount++;
      continue;
    }
    for (const k of dupKeys) seenNameKeys.add(k);
    brandNewCandidates.push(item);
  }

  let keptNew = brandNewCandidates;
  let skippedBlurryCount = 0;
  let uncheckedCount = 0;

  if (brandNewCandidates.length > 0) {
    const sharpnessResult = await filterOutBlurryNewWallpapers(brandNewCandidates, {
      level: options?.sharpnessLevel,
    });
    keptNew = sharpnessResult.kept;
    skippedBlurryCount = sharpnessResult.skippedBlurry.length;
    uncheckedCount = sharpnessResult.uncheckedCount;
  }

  const fresh = [...alreadyCachedUpdates, ...keptNew];
  let addedCount = 0;

  if (fresh.length > 0) {
    try {
      const map = new Map<string, WallpaperItem>();
      const freshIds = new Set<string>();
      for (const item of [...existing, ...fresh]) {
        if (!item?.id || BUILTIN_CURATED_IDS.has(item.id)) continue;
        const prev = map.get(item.id);
        if (!prev) {
          map.set(item.id, item);
          if (!existingIds.has(item.id)) {
            addedCount++;
          }
        } else {
          map.set(item.id, {
            ...prev,
            ...(prev.description ? {} : item.description ? { description: item.description } : {}),
            ...(typeof prev.latitude === 'number'
              ? {}
              : typeof item.latitude === 'number'
              ? { latitude: item.latitude }
              : {}),
            ...(typeof prev.longitude === 'number'
              ? {}
              : typeof item.longitude === 'number'
              ? { longitude: item.longitude }
              : {}),
            ...(prev.takenAt ? {} : item.takenAt ? { takenAt: item.takenAt } : {}),
          });
        }
      }
      for (const item of fresh) {
        if (item?.id) freshIds.add(item.id);
      }
      writeRemoteCacheItems(Array.from(map.values()));
      const remainingPurged = readPurgedLinks().filter((item) => !freshIds.has(item.id));
      writePurgedLinks(remainingPurged);
    } catch {
      // Ignore storage quota errors
    }
  }

  return {
    items: loadMergedCuratedCatalog(),
    addedCount,
    skippedBlurryCount,
    skippedDuplicateCount,
    uncheckedCount,
  };
}

export async function refreshOpenArchiveCatalog(
  targetCategory?: CuratedCategory,
  stepDelayMs = 650
): Promise<WallpaperItem[]> {
  const result = await refreshOpenArchiveCatalogWithStats(targetCategory, stepDelayMs);
  return result.items;
}
