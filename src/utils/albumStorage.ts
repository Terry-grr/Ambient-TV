import { WallpaperItem } from '../types/launcher';
import {
  buildPolyHavenTonemappedUrl,
  cropEquirectangularTo1080p,
  isPolyHavenCropRef,
  makePolyHavenCropRef,
  parsePolyHavenCropSlug,
} from './equirectCrop';
import {
  buildLocationDateTitle,
  computePhotoFingerprint,
  extractJpegExifMetadata,
  PhotoMetadata,
  reverseGeocodeLocationName,
  reverseGeocodeLocationNameDetailed,
} from './photoMetadata';

const DB_NAME = 'ambient_tv_launcher_albums';
const STORE_NAME = 'local_photos';
const CROPS_STORE_NAME = 'panorama_crops';
const FOLDER_HANDLES_STORE = 'folder_handles';
const SAVED_FOLDER_KEY = 'primary_sync_folder';
const DB_VERSION = 4;

const LOCAL_PHOTO_PREFIX = 'local-photo://';
const THUMB_WIDTH = 360;
const THUMB_HEIGHT = 202;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/heic',
  'image/heif',
  'image/tiff',
  'image/x-adobe-dng',
]);

let fullResLruLimit = 4;

// Full-resolution LRU caches (key -> blob object URL, Map iteration preserves insertion/MRU order)
const activeBlobUrls = new Map<string, string>();
const activeCropBlobUrls = new Map<string, string>();

// Lightweight 360x202 JPEG thumbnail object URLs & preview data URLs for grids / QR library manager
const activeThumbUrls = new Map<string, string>();
const activeCropThumbUrls = new Map<string, string>();
const activeCropPreviewUrls = new Map<string, string>();

const inFlightCropJobs = new Map<string, Promise<string | null>>();
const inFlightLocalPhotoJobs = new Map<string, Promise<string | null>>();
const cropListeners = new Set<() => void>();
const localPhotoListeners = new Set<() => void>();

export function makeLocalPhotoRef(id: string): string {
  return `${LOCAL_PHOTO_PREFIX}${id}`;
}

export function isLocalPhotoRef(raw?: string | null): boolean {
  return typeof raw === 'string' && raw.startsWith(LOCAL_PHOTO_PREFIX) && raw.length > LOCAL_PHOTO_PREFIX.length;
}

export function parseLocalPhotoId(raw?: string | null): string | null {
  if (!isLocalPhotoRef(raw)) return null;
  return raw!.slice(LOCAL_PHOTO_PREFIX.length);
}

let cropNotifyTimer: number | null = null;
let localPhotoNotifyTimer: number | null = null;

function notifyCropListeners(): void {
  if (cropNotifyTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(cropNotifyTimer);
    cropNotifyTimer = null;
  }
  for (const listener of cropListeners) {
    listener();
  }
}

function scheduleNotifyCropListeners(delayMs = 120): void {
  if (cropListeners.size === 0) return;
  if (typeof window === 'undefined') {
    notifyCropListeners();
    return;
  }
  if (cropNotifyTimer !== null) return;
  cropNotifyTimer = window.setTimeout(() => {
    cropNotifyTimer = null;
    for (const listener of cropListeners) {
      listener();
    }
  }, delayMs);
}

function notifyLocalPhotoListeners(): void {
  if (localPhotoNotifyTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(localPhotoNotifyTimer);
    localPhotoNotifyTimer = null;
  }
  for (const listener of localPhotoListeners) {
    listener();
  }
}

function scheduleNotifyLocalPhotoListeners(delayMs = 120): void {
  if (localPhotoListeners.size === 0) return;
  if (typeof window === 'undefined') {
    notifyLocalPhotoListeners();
    return;
  }
  if (localPhotoNotifyTimer !== null) return;
  localPhotoNotifyTimer = window.setTimeout(() => {
    localPhotoNotifyTimer = null;
    for (const listener of localPhotoListeners) {
      listener();
    }
  }, delayMs);
}

export function subscribePolyHavenCrops(listener: () => void): () => void {
  cropListeners.add(listener);
  return () => {
    cropListeners.delete(listener);
  };
}

export function subscribeLocalPhotos(listener: () => void): () => void {
  localPhotoListeners.add(listener);
  return () => {
    localPhotoListeners.delete(listener);
  };
}

function evictFullResLruToLimit(): void {
  const perStoreLimit = Math.max(2, fullResLruLimit);
  while (activeBlobUrls.size > perStoreLimit) {
    const oldestKey = activeBlobUrls.keys().next().value;
    if (oldestKey === undefined) break;
    const oldUrl = activeBlobUrls.get(oldestKey);
    activeBlobUrls.delete(oldestKey);
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl);
    }
  }
  while (activeCropBlobUrls.size > perStoreLimit) {
    const oldestKey = activeCropBlobUrls.keys().next().value;
    if (oldestKey === undefined) break;
    const oldUrl = activeCropBlobUrls.get(oldestKey);
    activeCropBlobUrls.delete(oldestKey);
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl);
    }
  }
}

export function setFullResLruLimit(limit: number): void {
  const safeLimit = Math.max(2, Math.min(12, Math.floor(limit)));
  if (safeLimit === fullResLruLimit) return;
  fullResLruLimit = safeLimit;
  evictFullResLruToLimit();
}

function touchFullResBlobUrl(id: string, blob: Blob): string {
  const existing = activeBlobUrls.get(id);
  if (existing) {
    // Refresh MRU position without recreating object URL
    activeBlobUrls.delete(id);
    activeBlobUrls.set(id, existing);
    return existing;
  }
  const url = URL.createObjectURL(blob);
  activeBlobUrls.set(id, url);
  evictFullResLruToLimit();
  return url;
}

function touchCropFullResBlobUrl(slug: string, blob: Blob): string {
  const existing = activeCropBlobUrls.get(slug);
  if (existing) {
    activeCropBlobUrls.delete(slug);
    activeCropBlobUrls.set(slug, existing);
    return existing;
  }
  const url = URL.createObjectURL(blob);
  activeCropBlobUrls.set(slug, url);
  evictFullResLruToLimit();
  return url;
}

const THUMB_LRU_LIMIT = 36;

function registerThumbBlobUrl(id: string, thumbBlob: Blob): string {
  const existing = activeThumbUrls.get(id);
  if (existing) {
    URL.revokeObjectURL(existing);
    activeThumbUrls.delete(id);
  }
  const url = URL.createObjectURL(thumbBlob);
  activeThumbUrls.set(id, url);
  while (activeThumbUrls.size > THUMB_LRU_LIMIT) {
    const oldestKey = activeThumbUrls.keys().next().value;
    if (oldestKey === undefined) break;
    const oldUrl = activeThumbUrls.get(oldestKey);
    activeThumbUrls.delete(oldestKey);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
  }
  return url;
}

function registerCropThumbBlobUrl(slug: string, thumbBlob: Blob): string {
  const existing = activeCropThumbUrls.get(slug);
  if (existing) {
    URL.revokeObjectURL(existing);
    activeCropThumbUrls.delete(slug);
  }
  const url = URL.createObjectURL(thumbBlob);
  activeCropThumbUrls.set(slug, url);
  while (activeCropThumbUrls.size > THUMB_LRU_LIMIT) {
    const oldestKey = activeCropThumbUrls.keys().next().value;
    if (oldestKey === undefined) break;
    const oldUrl = activeCropThumbUrls.get(oldestKey);
    activeCropThumbUrls.delete(oldestKey);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
  }
  return url;
}

/**
 * Releases non-active full-resolution blob URLs when moving to background
 * while keeping lightweight grid thumbnails and IndexedDB originals intact.
 */
export function releaseUnusedFullResUrls(
  keepImageUrls: string[] = [],
  maxItems = Number.POSITIVE_INFINITY
): number {
  const keepLocalIds = new Set<string>();
  const keepCropSlugs = new Set<string>();
  for (const ref of keepImageUrls) {
    const localId = parseLocalPhotoId(ref);
    if (localId) keepLocalIds.add(localId);
    const cropSlug = parsePolyHavenCropSlug(ref);
    if (cropSlug) keepCropSlugs.add(cropSlug.toLowerCase());
  }

  let removed = 0;
  let remaining = 0;
  for (const [id, url] of Array.from(activeBlobUrls.entries())) {
    if (keepLocalIds.has(id)) continue;
    if (removed < maxItems) {
      URL.revokeObjectURL(url);
      activeBlobUrls.delete(id);
      removed += 1;
    } else {
      remaining += 1;
    }
  }
  for (const [slug, url] of Array.from(activeCropBlobUrls.entries())) {
    if (keepCropSlugs.has(slug)) continue;
    if (removed < maxItems) {
      URL.revokeObjectURL(url);
      activeCropBlobUrls.delete(slug);
      removed += 1;
    } else {
      remaining += 1;
    }
  }
  return remaining;
}

/**
 * Releases cached thumbnail object URLs and preview data URLs when backgrounded
 * so low-RAM TVs reclaim decoded image memory while IndexedDB keeps originals intact.
 */
export function releaseBackgroundThumbCaches(
  keepImageUrls: string[] = [],
  maxItems = Number.POSITIVE_INFINITY
): number {
  const keepLocalIds = new Set<string>();
  const keepCropSlugs = new Set<string>();
  for (const ref of keepImageUrls) {
    const localId = parseLocalPhotoId(ref);
    if (localId) keepLocalIds.add(localId);
    const cropSlug = parsePolyHavenCropSlug(ref);
    if (cropSlug) keepCropSlugs.add(cropSlug.toLowerCase());
  }

  let removed = 0;
  let remaining = 0;
  for (const [id, url] of Array.from(activeThumbUrls.entries())) {
    if (keepLocalIds.has(id)) continue;
    if (removed < maxItems) {
      URL.revokeObjectURL(url);
      activeThumbUrls.delete(id);
      removed += 1;
    } else {
      remaining += 1;
    }
  }
  for (const [slug, url] of Array.from(activeCropThumbUrls.entries())) {
    if (keepCropSlugs.has(slug)) continue;
    if (removed < maxItems) {
      URL.revokeObjectURL(url);
      activeCropThumbUrls.delete(slug);
      removed += 1;
    } else {
      remaining += 1;
    }
  }
  for (const slug of Array.from(activeCropPreviewUrls.keys())) {
    if (keepCropSlugs.has(slug)) continue;
    if (removed < maxItems) {
      activeCropPreviewUrls.delete(slug);
      removed += 1;
    } else {
      remaining += 1;
    }
  }
  return remaining;
}

interface StoredPhotoRecord {
  id: string;
  title: string;
  creator: string;
  album?: string;
  blob: Blob;
  thumbBlob?: Blob;
  createdAt: number;
  description?: string;
  locationLabel?: string;
  latitude?: number;
  longitude?: number;
  takenAt?: string;
  metadataDiagnostic?: string;
  locationLabelOverridden?: boolean;
  coordsOverridden?: boolean;
  fingerprint?: string;
  syncRelativePath?: string;
}

interface StoredCropRecord {
  slug: string;
  tonemappedUrl: string;
  blob: Blob;
  thumbBlob?: Blob;
  width: number;
  height: number;
  createdAt: number;
}

export interface LocalAlbumUploadMeta {
  title?: string;
  author?: string;
  album?: string;
  description?: string;
  locationLabel?: string;
  latitude?: number;
  longitude?: number;
  extractMetadata?: boolean;
  titleFromLocationDate?: boolean;
}

export interface LocalPhotoExtraMeta {
  description?: string;
  locationLabel?: string;
  latitude?: number | null;
  longitude?: number | null;
  locationLabelOverridden?: boolean;
  coordsOverridden?: boolean;
}

export interface FolderSyncEntry {
  file: File;
  relativePath: string;
}

export interface FolderSyncProgress {
  current: number;
  total: number;
  added: number;
  moved: number;
  skipped: number;
  errors: number;
  geocoded?: number;
  phase: 'backfill' | 'scan' | 'geocode';
  currentFile?: string;
  statusText?: string;
}

export interface FolderSyncResult {
  addedItems: WallpaperItem[];
  updatedItems: WallpaperItem[];
  skippedCount: number;
  errorCount: number;
  backfilledCount: number;
  totalScanned: number;
  folderName: string;
  geocodeFoundCount?: number;
  geocodeFailedCount?: number;
  noGpsCount?: number;
  overriddenCount?: number;
}

export function sanitizeWallpaperText(raw?: string, maxLen = 80): string {
  if (typeof raw !== 'string') return '';
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      out += raw[i];
    } else if (code === 9 || code === 10 || code === 13) {
      out += ' ';
    }
  }
  const collapsed = out.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  return collapsed.slice(0, maxLen).trim();
}

export function normalizeAlbumName(raw?: string): string {
  return sanitizeWallpaperText(raw, 48);
}

export function getAlbumPoolKey(album?: string): string | null {
  const normalized = normalizeAlbumName(album);
  return normalized ? normalized.toLowerCase() : null;
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openAlbumDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) {
    return cachedDbPromise;
  }
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => {
            if (settled) return;
            settled = true;
            cachedDbPromise = null;
            reject(new Error('Local photo storage timed out while opening.'));
          }, 8000)
        : null;

    const finishOk = (db: IDBDatabase) => {
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
      db.onversionchange = () => {
        cachedDbPromise = null;
        db.close();
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };

    const finishErr = (err: unknown) => {
      if (settled) return;
      settled = true;
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
      cachedDbPromise = null;
      reject(err);
    };

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(CROPS_STORE_NAME)) {
        db.createObjectStore(CROPS_STORE_NAME, { keyPath: 'slug' });
      }
      if (!db.objectStoreNames.contains(FOLDER_HANDLES_STORE)) {
        db.createObjectStore(FOLDER_HANDLES_STORE, { keyPath: 'key' });
      }
    };
    request.onblocked = () => {
      // Another open tab may hold an older DB connection; allow timeout to reject cleanly if stuck
    };
    request.onsuccess = () => finishOk(request.result);
    request.onerror = () => finishErr(request.error);
  });

  cachedDbPromise = promise;
  return promise;
}

const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|bmp|heic|heif|tiff?|dng)$/i;

function isSupportedImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime && ALLOWED_IMAGE_MIME_TYPES.has(mime)) return true;
  if (!mime || mime === 'application/octet-stream') {
    return ALLOWED_IMAGE_EXT_RE.test(file.name);
  }
  return false;
}

/**
 * Resolves an album name from a file's relative path:
 * - Nested files use the deepest subfolder name (e.g. "Trips/2025/Japan/a.jpg" -> "Japan").
 * - Root-level files use the main folder name (e.g. "Wallpapers/a.jpg" -> "Wallpapers").
 */
export function resolveAlbumFromRelativePath(
  relativePath: string,
  rootFolderFallback?: string
): string {
  const cleaned = relativePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const parts = cleaned
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    // Exclude filename at the end; take the deepest containing folder
    return normalizeAlbumName(parts[parts.length - 2]);
  }
  return normalizeAlbumName(rootFolderFallback);
}

function recordToWallpaperItem(rec: StoredPhotoRecord): WallpaperItem {
  const album = normalizeAlbumName(rec.album);
  return {
    id: rec.id,
    title: rec.title,
    creator: rec.creator,
    ...(album ? { album } : {}),
    sourceUrl: `local-album://${encodeURIComponent(rec.creator)}/${encodeURIComponent(rec.title)}`,
    imageUrl: makeLocalPhotoRef(rec.id),
    sourceType: 'local-album' as const,
    ...(rec.description ? { description: rec.description } : {}),
    ...(rec.locationLabel ? { locationLabel: rec.locationLabel } : {}),
    ...(typeof rec.latitude === 'number' ? { latitude: rec.latitude } : {}),
    ...(typeof rec.longitude === 'number' ? { longitude: rec.longitude } : {}),
    ...(rec.takenAt ? { takenAt: rec.takenAt } : {}),
    ...(rec.metadataDiagnostic ? { metadataDiagnostic: rec.metadataDiagnostic } : {}),
  };
}

interface DirectoryPickerHandleLike {
  name: string;
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  values: () => AsyncIterable<{
    kind: 'file' | 'directory';
    name: string;
    getFile?: () => Promise<File>;
  }>;
}

export function supportsDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export async function pickLocalDirectoryHandle(): Promise<DirectoryPickerHandleLike | null> {
  if (!supportsDirectoryPicker()) return null;
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'read' }) => Promise<DirectoryPickerHandleLike>;
    }
  ).showDirectoryPicker;
  const handle = await picker({ mode: 'read' });
  await saveDirectoryHandle(handle);
  return handle;
}

export async function saveDirectoryHandle(handle: DirectoryPickerHandleLike): Promise<void> {
  try {
    const db = await openAlbumDb();
    const tx = db.transaction(FOLDER_HANDLES_STORE, 'readwrite');
    tx.objectStore(FOLDER_HANDLES_STORE).put({
      key: SAVED_FOLDER_KEY,
      name: handle.name,
      handle,
      updatedAt: Date.now(),
    });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore WebView IndexedDB handle cloning restrictions
  }
}

export async function loadSavedDirectoryHandleInfo(): Promise<{
  name: string;
  handle: DirectoryPickerHandleLike;
} | null> {
  try {
    const db = await openAlbumDb();
    const rec = await new Promise<
      { key: string; name?: string; handle?: DirectoryPickerHandleLike } | undefined
    >((resolve) => {
      const tx = db.transaction(FOLDER_HANDLES_STORE, 'readonly');
      const req = tx.objectStore(FOLDER_HANDLES_STORE).get(SAVED_FOLDER_KEY);
      req.onsuccess = () =>
        resolve(
          req.result as
            | { key: string; name?: string; handle?: DirectoryPickerHandleLike }
            | undefined
        );
      req.onerror = () => resolve(undefined);
    });
    if (rec?.handle && typeof rec.handle.values === 'function') {
      return { name: rec.name || rec.handle.name || 'Local Folder', handle: rec.handle };
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearSavedDirectoryHandle(): Promise<void> {
  try {
    const db = await openAlbumDb();
    const tx = db.transaction(FOLDER_HANDLES_STORE, 'readwrite');
    tx.objectStore(FOLDER_HANDLES_STORE).delete(SAVED_FOLDER_KEY);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function ensureDirectoryReadPermission(
  handle: DirectoryPickerHandleLike
): Promise<boolean> {
  if (typeof handle.queryPermission === 'function') {
    const current = await handle.queryPermission({ mode: 'read' });
    if (current === 'granted') return true;
  }
  if (typeof handle.requestPermission === 'function') {
    const next = await handle.requestPermission({ mode: 'read' });
    return next === 'granted';
  }
  return true;
}

export async function collectFolderEntriesFromHandle(
  handle: DirectoryPickerHandleLike
): Promise<{ folderName: string; entries: FolderSyncEntry[] }> {
  const folderName = sanitizeWallpaperText(handle.name, 64) || 'Local Folder';
  const entries: FolderSyncEntry[] = [];

  async function walk(dir: DirectoryPickerHandleLike, prefix: string): Promise<void> {
    for await (const entry of dir.values()) {
      if (entry.kind === 'directory') {
        await walk(entry as unknown as DirectoryPickerHandleLike, `${prefix}${entry.name}/`);
      } else if (entry.kind === 'file' && typeof entry.getFile === 'function') {
        try {
          const file = await entry.getFile();
          if (isSupportedImageFile(file)) {
            entries.push({
              file,
              relativePath: `${prefix}${entry.name}`,
            });
          }
        } catch {
          // Skip unreadable files without aborting folder scan
        }
      }
    }
  }

  await walk(handle, `${folderName}/`);
  return { folderName, entries };
}

function cleanFileName(name: string): string {
  return name
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Local Album Photo';
}

async function createCompactThumbnailBlob(sourceBlob: Blob): Promise<Blob | undefined> {
  if (typeof document === 'undefined') return undefined;
  let bitmap: ImageBitmap | null = null;
  let fallbackUrl: string | null = null;
  try {
    let srcW = 0;
    let srcH = 0;
    let drawable: CanvasImageSource;

    if (typeof createImageBitmap === 'function') {
      const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
        new Promise<T>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error('bitmap-timeout')), ms);
          p.then(
            (val) => {
              window.clearTimeout(timer);
              resolve(val);
            },
            (err) => {
              window.clearTimeout(timer);
              reject(err);
            }
          );
        });
      try {
        bitmap = await withTimeout(
          createImageBitmap(sourceBlob, {
            resizeWidth: 720,
            resizeQuality: 'medium',
          } as ImageBitmapOptions),
          6000
        );
      } catch {
        bitmap = await withTimeout(createImageBitmap(sourceBlob), 6000);
      }
      srcW = bitmap.width;
      srcH = bitmap.height;
      drawable = bitmap;
    } else {
      fallbackUrl = URL.createObjectURL(sourceBlob);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        const timer = window.setTimeout(() => reject(new Error('timeout')), 5000);
        el.onload = () => {
          window.clearTimeout(timer);
          resolve(el);
        };
        el.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('error'));
        };
        el.src = fallbackUrl!;
      });
      srcW = img.naturalWidth || img.width;
      srcH = img.naturalHeight || img.height;
      drawable = img;
    }

    if (srcW <= 0 || srcH <= 0) return undefined;

    const canvas = document.createElement('canvas');
    canvas.width = THUMB_WIDTH;
    canvas.height = THUMB_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const targetRatio = THUMB_WIDTH / THUMB_HEIGHT;
    const srcRatio = srcW / srcH;
    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;
    if (srcRatio > targetRatio) {
      sw = srcH * targetRatio;
      sx = (srcW - sw) * 0.5;
    } else if (srcRatio < targetRatio) {
      sh = srcW / targetRatio;
      sy = (srcH - sh) * 0.5;
    }

    ctx.drawImage(drawable, sx, sy, sw, sh, 0, 0, THUMB_WIDTH, THUMB_HEIGHT);
    const thumb = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.78)
    );
    canvas.width = 1;
    canvas.height = 1;
    return thumb ?? undefined;
  } catch {
    return undefined;
  } finally {
    if (bitmap) bitmap.close();
    if (fallbackUrl) URL.revokeObjectURL(fallbackUrl);
  }
}

export async function savePolyHavenCrop(
  slug: string,
  blob: Blob,
  previewDataUrl?: string,
  tonemappedUrl?: string
): Promise<string> {
  const cleanSlug = slug.trim().toLowerCase();
  const ref = makePolyHavenCropRef(cleanSlug);
  touchCropFullResBlobUrl(cleanSlug, blob);
  if (previewDataUrl) {
    activeCropPreviewUrls.set(cleanSlug, previewDataUrl);
  }
  const thumbBlob = await createCompactThumbnailBlob(blob);
  if (thumbBlob) {
    registerCropThumbBlobUrl(cleanSlug, thumbBlob);
  }
  try {
    const db = await openAlbumDb();
    const tx = db.transaction(CROPS_STORE_NAME, 'readwrite');
    const store = tx.objectStore(CROPS_STORE_NAME);
    const rec: StoredCropRecord = {
      slug: cleanSlug,
      tonemappedUrl: tonemappedUrl || buildPolyHavenTonemappedUrl(cleanSlug),
      blob,
      ...(thumbBlob ? { thumbBlob } : {}),
      width: 1920,
      height: 1080,
      createdAt: Date.now(),
    };
    store.put(rec);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Keep runtime blob URL even if IndexedDB storage quota is constrained
  }
  notifyCropListeners();
  return ref;
}

export async function hydratePolyHavenCrops(): Promise<void> {
  try {
    const db = await openAlbumDb();
    let changed = false;
    const backfillSlugs: string[] = [];

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CROPS_STORE_NAME, 'readonly');
      const req = tx.objectStore(CROPS_STORE_NAME).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const rec = cursor.value as StoredCropRecord | undefined;
        if (rec?.slug && !activeCropThumbUrls.has(rec.slug)) {
          if (rec.thumbBlob) {
            registerCropThumbBlobUrl(rec.slug, rec.thumbBlob);
            changed = true;
          } else if (rec.blob) {
            backfillSlugs.push(rec.slug);
          }
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });

    if (changed) {
      scheduleNotifyCropListeners(60);
    }

    if (backfillSlugs.length > 0) {
      void backfillMissingCropThumbs(backfillSlugs);
    }
  } catch {
    // Ignore IndexedDB unavailability
  }
}

async function backfillMissingCropThumbs(slugs: string[]): Promise<void> {
  for (const slug of slugs) {
    try {
      const db = await openAlbumDb();
      const rec = await new Promise<StoredCropRecord | undefined>((resolve) => {
        const tx = db.transaction(CROPS_STORE_NAME, 'readonly');
        const req = tx.objectStore(CROPS_STORE_NAME).get(slug);
        req.onsuccess = () => resolve(req.result as StoredCropRecord | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (!rec?.blob || rec.thumbBlob) continue;
      const thumbBlob = await createCompactThumbnailBlob(rec.blob);
      if (!thumbBlob) continue;
      registerCropThumbBlobUrl(slug, thumbBlob);
      const txW = db.transaction(CROPS_STORE_NAME, 'readwrite');
      txW.objectStore(CROPS_STORE_NAME).put({ ...rec, thumbBlob });
      scheduleNotifyCropListeners(160);
      await new Promise((r) => setTimeout(r, 80));
    } catch {
      // Ignore single backfill error
    }
  }
}

export function getPolyHavenCropPreviewUrl(slug: string): string | null {
  const clean = slug.trim().toLowerCase();
  return (
    activeCropThumbUrls.get(clean) ??
    activeCropPreviewUrls.get(clean) ??
    activeCropBlobUrls.get(clean) ??
    null
  );
}

export function getPolyHavenCropBlobUrl(slug: string): string | null {
  return activeCropBlobUrls.get(slug.trim().toLowerCase()) ?? null;
}

export function resolveWallpaperDisplayUrl(imageUrl?: string | null): string {
  if (!imageUrl) return '';
  if (isLocalPhotoRef(imageUrl)) {
    const id = parseLocalPhotoId(imageUrl);
    if (!id) return '';
    const full = activeBlobUrls.get(id);
    if (full) return full;
    // Allow immediate thumbnail fallback while full-res LRU hydrates
    return activeThumbUrls.get(id) ?? '';
  }
  if (!isPolyHavenCropRef(imageUrl)) return imageUrl;
  const slug = parsePolyHavenCropSlug(imageUrl);
  if (!slug) return '';
  const clean = slug.toLowerCase();
  return activeCropBlobUrls.get(clean) ?? activeCropThumbUrls.get(clean) ?? '';
}

const inFlightThumbHydrations = new Set<string>();
let localThumbQueueTail: Promise<void> = Promise.resolve();

function ensureLocalPhotoThumbnail(id: string): void {
  if (activeThumbUrls.has(id) || inFlightThumbHydrations.has(id)) return;
  inFlightThumbHydrations.add(id);

  localThumbQueueTail = localThumbQueueTail
    .then(async () => {
      if (activeThumbUrls.has(id)) return;
      try {
        const db = await openAlbumDb();
        const rec = await new Promise<StoredPhotoRecord | undefined>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(id);
          req.onsuccess = () => resolve(req.result as StoredPhotoRecord | undefined);
          req.onerror = () => resolve(undefined);
        });
        if (!rec) return;
        if (rec.thumbBlob) {
          registerThumbBlobUrl(id, rec.thumbBlob);
          scheduleNotifyLocalPhotoListeners(100);
          return;
        }
        if (rec.blob) {
          const thumbBlob = await createCompactThumbnailBlob(rec.blob);
          if (thumbBlob) {
            registerThumbBlobUrl(id, thumbBlob);
            const txW = db.transaction(STORE_NAME, 'readwrite');
            txW.objectStore(STORE_NAME).put({ ...rec, thumbBlob });
            scheduleNotifyLocalPhotoListeners(120);
          }
        }
      } catch {
        // Ignore on-demand thumb fallback errors
      } finally {
        inFlightThumbHydrations.delete(id);
      }
    })
    .catch(() => {
      inFlightThumbHydrations.delete(id);
    });
}

export function deriveCompactGridImageUrl(imageUrl: string): string {
  if (imageUrl.includes('upload.wikimedia.org/wikipedia/commons/thumb/')) {
    return imageUrl.replace(/\/\d+px-([^/?#]+)(\?.*)?$/i, '/480px-$1');
  }
  return imageUrl;
}

export function resolveWallpaperThumbnailUrl(imageUrl?: string | null): string {
  if (!imageUrl) return '';
  if (isLocalPhotoRef(imageUrl)) {
    const id = parseLocalPhotoId(imageUrl);
    if (!id) return '';
    const thumb = activeThumbUrls.get(id) ?? activeBlobUrls.get(id);
    if (!thumb && typeof indexedDB !== 'undefined') {
      ensureLocalPhotoThumbnail(id);
    }
    return thumb ?? '';
  }
  if (isPolyHavenCropRef(imageUrl)) {
    const slug = parsePolyHavenCropSlug(imageUrl);
    if (!slug) return '';
    const clean = slug.toLowerCase();
    return (
      activeCropThumbUrls.get(clean) ??
      activeCropPreviewUrls.get(clean) ??
      activeCropBlobUrls.get(clean) ??
      ''
    );
  }
  return deriveCompactGridImageUrl(imageUrl);
}

export function isFullResLocalWallpaperLoaded(imageUrl?: string | null): boolean {
  if (!imageUrl) return true;
  if (isLocalPhotoRef(imageUrl)) {
    const id = parseLocalPhotoId(imageUrl);
    return Boolean(id && activeBlobUrls.has(id));
  }
  if (isPolyHavenCropRef(imageUrl)) {
    const slug = parsePolyHavenCropSlug(imageUrl);
    return Boolean(slug && activeCropBlobUrls.has(slug.toLowerCase()));
  }
  return true;
}

export async function ensureLocalPhotoResolved(id: string): Promise<string | null> {
  const ref = makeLocalPhotoRef(id);
  const existing = activeBlobUrls.get(id);
  if (existing) {
    activeBlobUrls.delete(id);
    activeBlobUrls.set(id, existing);
    return ref;
  }

  const existingJob = inFlightLocalPhotoJobs.get(id);
  if (existingJob) return existingJob;

  const job = (async (): Promise<string | null> => {
    try {
      const db = await openAlbumDb();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const rec = await new Promise<StoredPhotoRecord | undefined>((resolve, reject) => {
        const req = store.get(id);
        req.onsuccess = () => resolve(req.result as StoredPhotoRecord | undefined);
        req.onerror = () => reject(req.error);
      });
      if (!rec?.blob) return null;
      touchFullResBlobUrl(id, rec.blob);
      if (rec.thumbBlob && !activeThumbUrls.has(id)) {
        registerThumbBlobUrl(id, rec.thumbBlob);
      }
      notifyLocalPhotoListeners();
      return ref;
    } catch {
      return null;
    }
  })().finally(() => {
    inFlightLocalPhotoJobs.delete(id);
  });

  inFlightLocalPhotoJobs.set(id, job);
  return job;
}

export async function ensurePolyHavenCropResolved(
  slug: string,
  tonemappedUrl?: string,
  signal?: AbortSignal
): Promise<string | null> {
  const cleanSlug = slug.trim().toLowerCase();
  const ref = makePolyHavenCropRef(cleanSlug);
  const existing = activeCropBlobUrls.get(cleanSlug);
  if (existing) {
    activeCropBlobUrls.delete(cleanSlug);
    activeCropBlobUrls.set(cleanSlug, existing);
    return ref;
  }

  const existingJob = inFlightCropJobs.get(cleanSlug);
  if (existingJob) {
    return existingJob;
  }

  const job = (async (): Promise<string | null> => {
    try {
      const db = await openAlbumDb();
      const tx = db.transaction(CROPS_STORE_NAME, 'readonly');
      const store = tx.objectStore(CROPS_STORE_NAME);
      const cached = await new Promise<StoredCropRecord | undefined>((resolve, reject) => {
        const req = store.get(cleanSlug);
        req.onsuccess = () => resolve(req.result as StoredCropRecord | undefined);
        req.onerror = () => reject(req.error);
      });
      if (cached?.blob) {
        touchCropFullResBlobUrl(cleanSlug, cached.blob);
        if (cached.thumbBlob && !activeCropThumbUrls.has(cleanSlug)) {
          registerCropThumbBlobUrl(cleanSlug, cached.thumbBlob);
        }
        scheduleNotifyCropListeners(80);
        return ref;
      }
    } catch {
      // Fall through to remote fetch + crop
    }

    if (signal?.aborted) return null;
    const sourceUrl = tonemappedUrl || buildPolyHavenTonemappedUrl(cleanSlug);
    const result = await cropEquirectangularTo1080p(sourceUrl, signal);
    if (!result) {
      return null;
    }
    return savePolyHavenCrop(cleanSlug, result.blob, result.previewDataUrl, sourceUrl);
  })().finally(() => {
    inFlightCropJobs.delete(cleanSlug);
  });

  inFlightCropJobs.set(cleanSlug, job);
  return job;
}

export async function deletePolyHavenCrop(slugOrRef: string): Promise<void> {
  const parsed = isPolyHavenCropRef(slugOrRef)
    ? parsePolyHavenCropSlug(slugOrRef)
    : slugOrRef.trim().toLowerCase();
  if (!parsed) return;
  const existing = activeCropBlobUrls.get(parsed);
  if (existing) {
    URL.revokeObjectURL(existing);
    activeCropBlobUrls.delete(parsed);
  }
  const existingThumb = activeCropThumbUrls.get(parsed);
  if (existingThumb) {
    URL.revokeObjectURL(existingThumb);
    activeCropThumbUrls.delete(parsed);
  }
  activeCropPreviewUrls.delete(parsed);
  notifyCropListeners();
  try {
    const db = await openAlbumDb();
    const tx = db.transaction(CROPS_STORE_NAME, 'readwrite');
    tx.objectStore(CROPS_STORE_NAME).delete(parsed);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function saveLocalAlbumFiles(
  files: FileList | File[],
  meta?: LocalAlbumUploadMeta
): Promise<WallpaperItem[]> {
  const imageFiles = Array.from(files).filter((file) => isSupportedImageFile(file));
  if (imageFiles.length === 0) return [];

  const metaTitle = sanitizeWallpaperText(meta?.title, 80);
  const metaAuthor = sanitizeWallpaperText(meta?.author, 64);
  const metaAlbum = normalizeAlbumName(meta?.album);
  const metaDescription = sanitizeWallpaperText(meta?.description, 320);
  const metaLocationLabel = sanitizeWallpaperText(meta?.locationLabel, 100);
  const metaHasCoords =
    typeof meta?.latitude === 'number' &&
    Number.isFinite(meta.latitude) &&
    typeof meta?.longitude === 'number' &&
    Number.isFinite(meta.longitude);
  const storeDescMeta = meta?.extractMetadata !== false;
  const useLocationDateTitle = Boolean(meta?.titleFromLocationDate);

  // Pre-generate thumbnails, fingerprints, and optional EXIF before opening readwrite IDB transaction
  const prepared: Array<{
    id: string;
    title: string;
    creator: string;
    relativeFolder: string;
    relativePath?: string;
    fileName: string;
    file: File;
    thumbBlob?: Blob;
    fingerprint?: string;
    exif: PhotoMetadata;
    resolvedLocationLabel?: string;
    createdAt: number;
  }> = [];

  for (let idx = 0; idx < imageFiles.length; idx += 1) {
    const file = imageFiles[idx];
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const rawRel =
      'webkitRelativePath' in file && typeof file.webkitRelativePath === 'string'
        ? file.webkitRelativePath
        : '';
    const relativeFolder = rawRel.includes('/')
      ? resolveAlbumFromRelativePath(rawRel) || 'Device Album'
      : 'Device Album';

    const creator = metaAuthor || relativeFolder;
    const [thumbBlob, fingerprint, exif] = await Promise.all([
      createCompactThumbnailBlob(file),
      computePhotoFingerprint(file).catch(() => undefined),
      extractJpegExifMetadata(file),
    ]);

    const itemLat = metaHasCoords ? meta!.latitude : exif.latitude;
    const itemLon = metaHasCoords ? meta!.longitude : exif.longitude;
    let resolvedLocationLabel = metaLocationLabel || exif.locationLabel || undefined;
    if (useLocationDateTitle && !resolvedLocationLabel && itemLat !== undefined && itemLon !== undefined) {
      resolvedLocationLabel = await reverseGeocodeLocationName(itemLat, itemLon);
    }

    const autoLocationDateTitle =
      useLocationDateTitle && !metaTitle
        ? buildLocationDateTitle({
            locationName: resolvedLocationLabel,
            takenAt: exif.takenAt,
            latitude: itemLat,
            longitude: itemLon,
          })
        : undefined;

    const title = metaTitle
      ? imageFiles.length === 1
        ? metaTitle
        : `${metaTitle} (${idx + 1})`
      : sanitizeWallpaperText(autoLocationDateTitle, 80) ||
        sanitizeWallpaperText(cleanFileName(file.name), 80) ||
        'Local Album Photo';

    prepared.push({
      id,
      title,
      creator,
      relativeFolder,
      relativePath: rawRel || undefined,
      fileName: file.name,
      file,
      thumbBlob,
      fingerprint,
      exif,
      resolvedLocationLabel,
      createdAt: Date.now() + idx,
    });
  }

  const db = await openAlbumDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  const createdItems: WallpaperItem[] = [];

  for (const item of prepared) {
    const finalDescription = metaDescription || (storeDescMeta ? item.exif.description : undefined);
    const finalLat = metaHasCoords ? meta!.latitude : item.exif.latitude;
    const finalLon = metaHasCoords ? meta!.longitude : item.exif.longitude;
    const finalLocationLabel = metaLocationLabel || item.resolvedLocationLabel;
    const record: StoredPhotoRecord = {
      id: item.id,
      title: item.title,
      creator: item.creator,
      ...(metaAlbum ? { album: metaAlbum } : {}),
      blob: item.file,
      ...(item.thumbBlob ? { thumbBlob: item.thumbBlob } : {}),
      createdAt: item.createdAt,
      ...(item.fingerprint ? { fingerprint: item.fingerprint } : {}),
      ...(item.relativePath ? { syncRelativePath: item.relativePath } : {}),
      ...(finalDescription ? { description: finalDescription } : {}),
      ...(finalLocationLabel ? { locationLabel: finalLocationLabel } : {}),
      ...(typeof finalLat === 'number' ? { latitude: finalLat } : {}),
      ...(typeof finalLon === 'number' ? { longitude: finalLon } : {}),
      ...(item.exif.takenAt ? { takenAt: item.exif.takenAt } : {}),
      ...(item.exif.metadataDiagnostic
        ? { metadataDiagnostic: item.exif.metadataDiagnostic }
        : {}),
    };
    store.put(record);
    if (item.thumbBlob) {
      registerThumbBlobUrl(item.id, item.thumbBlob);
    }
    touchFullResBlobUrl(item.id, item.file);
    createdItems.push(recordToWallpaperItem(record));
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  notifyLocalPhotoListeners();
  return createdItems;
}

/**
 * Imports a local folder or syncs changes:
 * - Deepest subfolder name becomes the album (root-level images use the main folder name).
 * - Merges same-name subfolders case-insensitively reusing the existing album label.
 * - Backfills content fingerprints on legacy stored photos.
 * - Skips exact duplicates, moves existing photos whose subfolder changed without duplicating blobs,
 *   and skips unreadable files without aborting the batch.
 */
export async function importOrSyncLocalFolder(
  source: FileList | File[] | FolderSyncEntry[],
  options?: {
    extractMetadata?: boolean;
    titleFromLocationDate?: boolean;
    rootFolderName?: string;
    onProgress?: (progress: FolderSyncProgress) => void;
  }
): Promise<FolderSyncResult> {
  const storeDescMeta = options?.extractMetadata !== false;
  const useLocationDateTitle = Boolean(options?.titleFromLocationDate);
  const extractMeta = storeDescMeta || useLocationDateTitle;
  const onProgress = options?.onProgress;

  const rawEntries: Array<File | FolderSyncEntry> =
    Array.isArray(source) ? source : Array.from(source as FileList);
  const normalizedEntries: FolderSyncEntry[] = rawEntries
    .map((entry): FolderSyncEntry => {
      if ('relativePath' in entry && 'file' in entry) {
        return entry;
      }
      const rel =
        'webkitRelativePath' in entry && typeof entry.webkitRelativePath === 'string'
          ? entry.webkitRelativePath
          : entry.name;
      return { file: entry, relativePath: rel };
    })
    .filter((entry) => isSupportedImageFile(entry.file));

  // Derive main folder name from the first relative path if not explicitly supplied
  let rootFolderName = normalizeAlbumName(options?.rootFolderName);
  if (!rootFolderName) {
    for (const entry of normalizedEntries) {
      const cleaned = entry.relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (cleaned.includes('/')) {
        rootFolderName = normalizeAlbumName(cleaned.split('/')[0]);
        if (rootFolderName) break;
      }
    }
  }
  const finalFolderName = rootFolderName || 'Local Folder';

  const db = await openAlbumDb();

  // 1. Read all existing local photo records
  const existingRecords: StoredPhotoRecord[] = await new Promise((resolve, reject) => {
    const out: StoredPhotoRecord[] = [];
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve(out);
        return;
      }
      if (cursor.value) out.push(cursor.value as StoredPhotoRecord);
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });

  // Case-insensitive album label registry so same-name subfolders merge cleanly
  const canonicalAlbumByKey = new Map<string, string>();
  const existingByFingerprint = new Map<string, StoredPhotoRecord>();
  const legacyMissingFingerprint: StoredPhotoRecord[] = [];

  for (const rec of existingRecords) {
    const key = getAlbumPoolKey(rec.album);
    if (key && rec.album && !canonicalAlbumByKey.has(key)) {
      canonicalAlbumByKey.set(key, rec.album);
    }
    if (rec.fingerprint) {
      existingByFingerprint.set(rec.fingerprint, rec);
    } else if (rec.blob) {
      legacyMissingFingerprint.push(rec);
    }
  }

  // 2. Backfill fingerprints for legacy photos stored before this update
  let backfilledCount = 0;
  for (let i = 0; i < legacyMissingFingerprint.length; i += 1) {
    const rec = legacyMissingFingerprint[i];
    onProgress?.({
      current: i + 1,
      total: legacyMissingFingerprint.length,
      added: 0,
      moved: 0,
      skipped: 0,
      errors: 0,
      phase: 'backfill',
      currentFile: rec.title,
    });
    try {
      const fp = await computePhotoFingerprint(rec.blob);
      rec.fingerprint = fp;
      existingByFingerprint.set(fp, rec);
      const txW = db.transaction(STORE_NAME, 'readwrite');
      txW.objectStore(STORE_NAME).put(rec);
      await new Promise<void>((resolve, reject) => {
        txW.oncomplete = () => resolve();
        txW.onerror = () => reject(txW.error);
      });
      backfilledCount += 1;
    } catch {
      // Skip legacy record if unreadable
    }
  }

  const resolveCanonicalAlbum = (candidate: string): string => {
    const clean = normalizeAlbumName(candidate) || finalFolderName;
    const key = clean.toLowerCase();
    const existing = canonicalAlbumByKey.get(key);
    if (existing) return existing;
    canonicalAlbumByKey.set(key, clean);
    return clean;
  };

  const addedItems: WallpaperItem[] = [];
  const updatedItems: WallpaperItem[] = [];
  let skippedCount = 0;
  let errorCount = 0;
  let geocodeFoundCount = 0;
  let geocodeFailedCount = 0;
  let noGpsCount = 0;
  let overriddenCount = 0;
  const total = normalizedEntries.length;

  // 3. Scan entries sequentially in bounded batches so TV memory stays healthy
  for (let idx = 0; idx < total; idx += 1) {
    const entry = normalizedEntries[idx];
    const file = entry.file;
    onProgress?.({
      current: idx + 1,
      total,
      added: addedItems.length,
      moved: updatedItems.length,
      skipped: skippedCount,
      errors: errorCount,
      phase: 'scan',
      currentFile: file.name,
    });

    try {
      const fp = await computePhotoFingerprint(file);
      const rawAlbum = resolveAlbumFromRelativePath(entry.relativePath, finalFolderName);
      const targetAlbum = resolveCanonicalAlbum(rawAlbum);
      const targetAlbumKey = targetAlbum.toLowerCase();

      const existing = existingByFingerprint.get(fp);
      if (existing) {
        const existingAlbumKey = getAlbumPoolKey(existing.album) ?? '';
        const albumChanged = existingAlbumKey !== targetAlbumKey;
        const pathChanged = existing.syncRelativePath !== entry.relativePath;
        const canFillLat = !existing.coordsOverridden && typeof existing.latitude !== 'number';
        const canFillLon = !existing.coordsOverridden && typeof existing.longitude !== 'number';
        const canFillLoc = !existing.locationLabelOverridden && !existing.locationLabel;
        const missingDesc = !existing.description;
        const missingDate = !existing.takenAt;
        const missingDiag = !existing.metadataDiagnostic;
        const needsMetadata =
          canFillLat ||
          canFillLon ||
          canFillLoc ||
          (storeDescMeta && missingDesc) ||
          missingDate ||
          missingDiag;

        if (albumChanged || pathChanged || needsMetadata) {
          const exif = needsMetadata ? await extractJpegExifMetadata(file) : {};
          const addLat = canFillLat && typeof exif.latitude === 'number';
          const addLon = canFillLon && typeof exif.longitude === 'number';
          const effectiveLat = addLat
            ? exif.latitude
            : typeof existing.latitude === 'number'
            ? existing.latitude
            : undefined;
          const effectiveLon = addLon
            ? exif.longitude
            : typeof existing.longitude === 'number'
            ? existing.longitude
            : undefined;

          let nextLoc = exif.locationLabel;
          if (
            canFillLoc &&
            !nextLoc &&
            !existing.coordsOverridden &&
            typeof effectiveLat === 'number' &&
            typeof effectiveLon === 'number'
          ) {
            const geoRes = await reverseGeocodeLocationNameDetailed(
              effectiveLat,
              effectiveLon,
              {
                onWaiting: () => {
                  onProgress?.({
                    current: idx + 1,
                    total,
                    added: addedItems.length,
                    moved: updatedItems.length,
                    skipped: skippedCount,
                    errors: errorCount,
                    geocoded: geocodeFoundCount,
                    phase: 'geocode',
                    currentFile: file.name,
                    statusText: 'Waiting 2s between location lookups…',
                  });
                },
                onRequesting: () => {
                  onProgress?.({
                    current: idx + 1,
                    total,
                    added: addedItems.length,
                    moved: updatedItems.length,
                    skipped: skippedCount,
                    errors: errorCount,
                    geocoded: geocodeFoundCount,
                    phase: 'geocode',
                    currentFile: file.name,
                    statusText: 'Looking up place name…',
                  });
                },
              }
            );
            nextLoc = geoRes.locationLabel;
            if (geoRes.status === 'found' || (geoRes.status === 'cached' && geoRes.locationLabel)) {
              geocodeFoundCount += 1;
            } else if (geoRes.status === 'rate-limited' || geoRes.status === 'error') {
              geocodeFailedCount += 1;
            }
          } else if (
            !existing.locationLabel &&
            !existing.locationLabelOverridden &&
            typeof effectiveLat !== 'number'
          ) {
            noGpsCount += 1;
          } else if (existing.locationLabelOverridden || existing.coordsOverridden) {
            overriddenCount += 1;
          }

          const addLoc = canFillLoc && Boolean(nextLoc);
          const addDesc = storeDescMeta && missingDesc && Boolean(exif.description);
          const addDate = missingDate && Boolean(exif.takenAt);
          const addDiag =
            Boolean(exif.metadataDiagnostic) &&
            exif.metadataDiagnostic !== existing.metadataDiagnostic;
          const addedMeta = addLat || addLon || addLoc || addDesc || addDate || addDiag;

          if (albumChanged || pathChanged || addedMeta) {
            const updatedRec: StoredPhotoRecord = {
              ...existing,
              album: targetAlbum,
              creator: albumChanged ? targetAlbum : existing.creator,
              syncRelativePath: entry.relativePath,
              ...(addDesc ? { description: exif.description } : {}),
              ...(addLoc ? { locationLabel: nextLoc } : {}),
              ...(addLat ? { latitude: exif.latitude } : {}),
              ...(addLon ? { longitude: exif.longitude } : {}),
              ...(addDate ? { takenAt: exif.takenAt } : {}),
              ...(addDiag ? { metadataDiagnostic: exif.metadataDiagnostic } : {}),
            };
            const txU = db.transaction(STORE_NAME, 'readwrite');
            txU.objectStore(STORE_NAME).put(updatedRec);
            await new Promise<void>((resolve, reject) => {
              txU.oncomplete = () => resolve();
              txU.onerror = () => reject(txU.error);
            });
            existingByFingerprint.set(fp, updatedRec);
            if (albumChanged || addedMeta) {
              updatedItems.push(recordToWallpaperItem(updatedRec));
            } else {
              skippedCount += 1;
            }
          } else {
            skippedCount += 1;
          }
        } else {
          skippedCount += 1;
        }
        continue;
      }

      const id = `local-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
      const [thumbBlob, exif] = await Promise.all([
        createCompactThumbnailBlob(file),
        extractJpegExifMetadata(file),
      ]);

      let resolvedLocationLabel: string | undefined = exif.locationLabel || undefined;
      if (
        useLocationDateTitle &&
        !resolvedLocationLabel &&
        typeof exif.latitude === 'number' &&
        typeof exif.longitude === 'number'
      ) {
        const geoRes = await reverseGeocodeLocationNameDetailed(
          exif.latitude,
          exif.longitude,
          {
            onWaiting: () => {
              onProgress?.({
                current: idx + 1,
                total,
                added: addedItems.length,
                moved: updatedItems.length,
                skipped: skippedCount,
                errors: errorCount,
                geocoded: geocodeFoundCount,
                phase: 'geocode',
                currentFile: file.name,
                statusText: 'Waiting 2s between location lookups…',
              });
            },
            onRequesting: () => {
              onProgress?.({
                current: idx + 1,
                total,
                added: addedItems.length,
                moved: updatedItems.length,
                skipped: skippedCount,
                errors: errorCount,
                geocoded: geocodeFoundCount,
                phase: 'geocode',
                currentFile: file.name,
                statusText: 'Looking up place name…',
              });
            },
          }
        );
        resolvedLocationLabel = geoRes.locationLabel;
        if (geoRes.status === 'found' || (geoRes.status === 'cached' && geoRes.locationLabel)) {
          geocodeFoundCount += 1;
        } else if (geoRes.status === 'rate-limited' || geoRes.status === 'error') {
          geocodeFailedCount += 1;
        }
      }

      const autoTitle = useLocationDateTitle
        ? buildLocationDateTitle({
            locationName: resolvedLocationLabel,
            takenAt: exif.takenAt,
            latitude: exif.latitude,
            longitude: exif.longitude,
          })
        : undefined;

      const title =
        sanitizeWallpaperText(autoTitle, 80) ||
        sanitizeWallpaperText(cleanFileName(file.name), 80) ||
        'Local Album Photo';

      const record: StoredPhotoRecord = {
        id,
        title,
        creator: targetAlbum,
        album: targetAlbum,
        blob: file,
        ...(thumbBlob ? { thumbBlob } : {}),
        createdAt: Date.now() + idx,
        fingerprint: fp,
        syncRelativePath: entry.relativePath,
        ...(storeDescMeta && exif.description ? { description: exif.description } : {}),
        ...(resolvedLocationLabel ? { locationLabel: resolvedLocationLabel } : {}),
        ...(typeof exif.latitude === 'number' ? { latitude: exif.latitude } : {}),
        ...(typeof exif.longitude === 'number' ? { longitude: exif.longitude } : {}),
        ...(exif.takenAt ? { takenAt: exif.takenAt } : {}),
        ...(exif.metadataDiagnostic ? { metadataDiagnostic: exif.metadataDiagnostic } : {}),
      };

      const txW = db.transaction(STORE_NAME, 'readwrite');
      txW.objectStore(STORE_NAME).put(record);
      await new Promise<void>((resolve, reject) => {
        txW.oncomplete = () => resolve();
        txW.onerror = () => reject(txW.error);
      });

      if (thumbBlob) {
        registerThumbBlobUrl(id, thumbBlob);
      }
      existingByFingerprint.set(fp, record);
      addedItems.push(recordToWallpaperItem(record));
    } catch {
      errorCount += 1;
    }

    // Yield briefly every 4 images so progress counter paints smoothly on TV WebViews
    if (idx % 4 === 3) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  if (addedItems.length > 0 || updatedItems.length > 0) {
    notifyLocalPhotoListeners();
  }

  return {
    addedItems,
    updatedItems,
    skippedCount,
    errorCount,
    backfilledCount,
    totalScanned: total,
    folderName: finalFolderName,
    geocodeFoundCount,
    geocodeFailedCount,
    noGpsCount,
    overriddenCount,
  };
}

/**
 * Re-scans already-imported local photos in IndexedDB for missing EXIF/location
 * metadata without prompting to pick a new folder. Preserves any locally
 * overwritten location label or GPS coordinates.
 */
export async function syncExistingLocalPhotosMetadata(options?: {
  extractMetadata?: boolean;
  folderName?: string;
  onProgress?: (progress: FolderSyncProgress) => void;
}): Promise<FolderSyncResult> {
  const storeDescMeta = options?.extractMetadata !== false;
  const onProgress = options?.onProgress;
  const label = normalizeAlbumName(options?.folderName) || 'Imported Photos';

  const db = await openAlbumDb();
  const existingRecords: StoredPhotoRecord[] = await new Promise((resolve, reject) => {
    const out: StoredPhotoRecord[] = [];
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) {
        resolve(out);
        return;
      }
      if (cursor.value) out.push(cursor.value as StoredPhotoRecord);
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });

  const updatedItems: WallpaperItem[] = [];
  let skippedCount = 0;
  let errorCount = 0;
  let geocodeFoundCount = 0;
  let geocodeFailedCount = 0;
  let noGpsCount = 0;
  let overriddenCount = 0;
  const total = existingRecords.length;

  for (let idx = 0; idx < total; idx += 1) {
    const rec = existingRecords[idx];
    onProgress?.({
      current: idx + 1,
      total,
      added: 0,
      moved: updatedItems.length,
      skipped: skippedCount,
      errors: errorCount,
      geocoded: geocodeFoundCount,
      phase: 'scan',
      currentFile: rec.title,
    });

    if (!rec.blob) {
      skippedCount += 1;
      continue;
    }

    try {
      const canFillLat = !rec.coordsOverridden && typeof rec.latitude !== 'number';
      const canFillLon = !rec.coordsOverridden && typeof rec.longitude !== 'number';
      const canFillLoc = !rec.locationLabelOverridden && !rec.locationLabel;
      const missingDesc = !rec.description;
      const missingDate = !rec.takenAt;
      const missingDiag = !rec.metadataDiagnostic;

      if (
        !canFillLat &&
        !canFillLon &&
        !canFillLoc &&
        !(storeDescMeta && missingDesc) &&
        !missingDate &&
        !missingDiag
      ) {
        if (rec.locationLabelOverridden || rec.coordsOverridden) {
          overriddenCount += 1;
        }
        skippedCount += 1;
        continue;
      }

      const exif = await extractJpegExifMetadata(rec.blob);
      const addLat = canFillLat && typeof exif.latitude === 'number';
      const addLon = canFillLon && typeof exif.longitude === 'number';
      const effectiveLat = addLat
        ? exif.latitude
        : typeof rec.latitude === 'number'
        ? rec.latitude
        : undefined;
      const effectiveLon = addLon
        ? exif.longitude
        : typeof rec.longitude === 'number'
        ? rec.longitude
        : undefined;

      let nextLoc = exif.locationLabel;
      if (
        canFillLoc &&
        !nextLoc &&
        !rec.coordsOverridden &&
        typeof effectiveLat === 'number' &&
        typeof effectiveLon === 'number'
      ) {
        const geoRes = await reverseGeocodeLocationNameDetailed(
          effectiveLat,
          effectiveLon,
          {
            onWaiting: () => {
              onProgress?.({
                current: idx + 1,
                total,
                added: 0,
                moved: updatedItems.length,
                skipped: skippedCount,
                errors: errorCount,
                geocoded: geocodeFoundCount,
                phase: 'geocode',
                currentFile: rec.title,
                statusText: 'Waiting 2s between location lookups…',
              });
            },
            onRequesting: () => {
              onProgress?.({
                current: idx + 1,
                total,
                added: 0,
                moved: updatedItems.length,
                skipped: skippedCount,
                errors: errorCount,
                geocoded: geocodeFoundCount,
                phase: 'geocode',
                currentFile: rec.title,
                statusText: 'Looking up place name…',
              });
            },
          }
        );
        nextLoc = geoRes.locationLabel;
        if (geoRes.status === 'found' || (geoRes.status === 'cached' && geoRes.locationLabel)) {
          geocodeFoundCount += 1;
        } else if (geoRes.status === 'rate-limited' || geoRes.status === 'error') {
          geocodeFailedCount += 1;
        }
      } else if (canFillLoc && !nextLoc && typeof effectiveLat !== 'number') {
        noGpsCount += 1;
      } else if (rec.locationLabelOverridden || rec.coordsOverridden) {
        overriddenCount += 1;
      }

      const addLoc = canFillLoc && Boolean(nextLoc);
      const addDesc = storeDescMeta && missingDesc && Boolean(exif.description);
      const addDate = missingDate && Boolean(exif.takenAt);
      const addDiag =
        Boolean(exif.metadataDiagnostic) &&
        exif.metadataDiagnostic !== rec.metadataDiagnostic;

      if (!addLat && !addLon && !addLoc && !addDesc && !addDate && !addDiag) {
        skippedCount += 1;
        continue;
      }

      const updated: StoredPhotoRecord = {
        ...rec,
        ...(addLat ? { latitude: exif.latitude } : {}),
        ...(addLon ? { longitude: exif.longitude } : {}),
        ...(addLoc ? { locationLabel: nextLoc } : {}),
        ...(addDate ? { takenAt: exif.takenAt } : {}),
        ...(addDesc ? { description: exif.description } : {}),
        ...(addDiag ? { metadataDiagnostic: exif.metadataDiagnostic } : {}),
      };

      const txW = db.transaction(STORE_NAME, 'readwrite');
      txW.objectStore(STORE_NAME).put(updated);
      await new Promise<void>((resolve, reject) => {
        txW.oncomplete = () => resolve();
        txW.onerror = () => reject(txW.error);
      });
      updatedItems.push(recordToWallpaperItem(updated));
    } catch {
      errorCount += 1;
    }

    if (idx % 4 === 3) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  if (updatedItems.length > 0) {
    notifyLocalPhotoListeners();
  }

  return {
    addedItems: [],
    updatedItems,
    skippedCount,
    errorCount,
    backfilledCount: 0,
    totalScanned: total,
    folderName: label,
    geocodeFoundCount,
    geocodeFailedCount,
    noGpsCount,
    overriddenCount,
  };
}

const metadataBackfillAttemptedIds = new Set<string>();

export async function loadLocalAlbumWallpapers(
  onMetadataBackfilled?: (updatedItems: WallpaperItem[]) => void
): Promise<WallpaperItem[]> {
  try {
    const db = await openAlbumDb();
    const itemsWithOrder: Array<{ createdAt: number; item: WallpaperItem }> = [];
    const backfillIds: string[] = [];
    const metaBackfillIds: string[] = [];

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        const rec = cursor.value as StoredPhotoRecord | undefined;
        if (rec?.id) {
          if (rec.thumbBlob) {
            registerThumbBlobUrl(rec.id, rec.thumbBlob);
          } else if (rec.blob) {
            // Defer thumbnail backfill while giving immediate access via LRU on demand
            backfillIds.push(rec.id);
          }
          if (
            rec.blob &&
            !metadataBackfillAttemptedIds.has(rec.id) &&
            ((!rec.coordsOverridden &&
              (typeof rec.latitude !== 'number' || typeof rec.longitude !== 'number')) ||
              (!rec.locationLabelOverridden && !rec.locationLabel) ||
              !rec.takenAt ||
              !rec.description ||
              !rec.metadataDiagnostic)
          ) {
            metaBackfillIds.push(rec.id);
          }
          itemsWithOrder.push({
            createdAt: rec.createdAt,
            item: recordToWallpaperItem(rec),
          });
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });

    itemsWithOrder.sort((a, b) => a.createdAt - b.createdAt);
    if (backfillIds.length > 0) {
      void backfillMissingLocalThumbs(backfillIds);
    }
    if (metaBackfillIds.length > 0) {
      void backfillMissingLocalMetadata(metaBackfillIds, onMetadataBackfilled);
    }
    return itemsWithOrder.map((entry) => entry.item);
  } catch {
    return [];
  }
}

async function backfillMissingLocalMetadata(
  ids: string[],
  onMetadataBackfilled?: (updatedItems: WallpaperItem[]) => void
): Promise<void> {
  const updatedBatch: WallpaperItem[] = [];
  for (const id of ids) {
    if (metadataBackfillAttemptedIds.has(id)) continue;
    metadataBackfillAttemptedIds.add(id);
    try {
      const db = await openAlbumDb();
      const rec = await new Promise<StoredPhotoRecord | undefined>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result as StoredPhotoRecord | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (!rec?.blob) continue;

      const missingLat = !rec.coordsOverridden && typeof rec.latitude !== 'number';
      const missingLon = !rec.coordsOverridden && typeof rec.longitude !== 'number';
      const missingLoc = !rec.locationLabelOverridden && !rec.locationLabel;
      const missingDate = !rec.takenAt;
      const missingDesc = !rec.description;
      const missingDiag = !rec.metadataDiagnostic;
      if (!missingLat && !missingLon && !missingLoc && !missingDate && !missingDesc && !missingDiag) continue;

      const exif = await extractJpegExifMetadata(rec.blob);
      const addLat = missingLat && typeof exif.latitude === 'number';
      const addLon = missingLon && typeof exif.longitude === 'number';
      const addLoc = missingLoc && Boolean(exif.locationLabel);
      const addDate = missingDate && Boolean(exif.takenAt);
      const addDesc = missingDesc && Boolean(exif.description);
      const addDiag = Boolean(exif.metadataDiagnostic) && exif.metadataDiagnostic !== rec.metadataDiagnostic;
      const refreshAutoDesc =
        addLat &&
        addLon &&
        Boolean(rec.description) &&
        rec.description!.startsWith('Taken: ') &&
        !rec.description!.includes('Location: ') &&
        Boolean(exif.description);
      if (!addLat && !addLon && !addLoc && !addDate && !addDesc && !addDiag && !refreshAutoDesc) continue;

      const updated: StoredPhotoRecord = {
        ...rec,
        ...(addLat ? { latitude: exif.latitude } : {}),
        ...(addLon ? { longitude: exif.longitude } : {}),
        ...(addLoc ? { locationLabel: exif.locationLabel } : {}),
        ...(addDate ? { takenAt: exif.takenAt } : {}),
        ...(addDesc || refreshAutoDesc ? { description: exif.description } : {}),
        ...(addDiag ? { metadataDiagnostic: exif.metadataDiagnostic } : {}),
      };

      const txW = db.transaction(STORE_NAME, 'readwrite');
      txW.objectStore(STORE_NAME).put(updated);
      await new Promise<void>((resolve, reject) => {
        txW.oncomplete = () => resolve();
        txW.onerror = () => reject(txW.error);
      });
      updatedBatch.push(recordToWallpaperItem(updated));
      await new Promise((r) => setTimeout(r, 40));
    } catch {
      // Ignore single metadata backfill failure
    }
  }
  if (updatedBatch.length > 0 && onMetadataBackfilled) {
    onMetadataBackfilled(updatedBatch);
  }
}

async function backfillMissingLocalThumbs(ids: string[]): Promise<void> {
  for (const id of ids) {
    if (activeThumbUrls.has(id)) continue;
    try {
      const db = await openAlbumDb();
      const rec = await new Promise<StoredPhotoRecord | undefined>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result as StoredPhotoRecord | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (!rec?.blob || rec.thumbBlob) continue;
      const thumbBlob = await createCompactThumbnailBlob(rec.blob);
      if (!thumbBlob) continue;
      registerThumbBlobUrl(id, thumbBlob);
      const txW = db.transaction(STORE_NAME, 'readwrite');
      txW.objectStore(STORE_NAME).put({ ...rec, thumbBlob });
      scheduleNotifyLocalPhotoListeners(180);
      await new Promise((r) => setTimeout(r, 80));
    } catch {
      // Ignore individual backfill failure
    }
  }
}

export async function removeLocalAlbumPhoto(id: string): Promise<void> {
  const existingUrl = activeBlobUrls.get(id);
  if (existingUrl) {
    URL.revokeObjectURL(existingUrl);
    activeBlobUrls.delete(id);
  }
  const existingThumb = activeThumbUrls.get(id);
  if (existingThumb) {
    URL.revokeObjectURL(existingThumb);
    activeThumbUrls.delete(id);
  }
  notifyLocalPhotoListeners();
  const db = await openAlbumDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  tx.objectStore(STORE_NAME).delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateLocalAlbumMetadata(
  id: string,
  title: string,
  creator: string,
  album?: string,
  extra?: LocalPhotoExtraMeta
): Promise<void> {
  const cleanTitle = sanitizeWallpaperText(title, 80) || 'Local Album Photo';
  const cleanCreator = sanitizeWallpaperText(creator, 64) || 'Device Album';
  const cleanAlbum = normalizeAlbumName(album);

  const db = await openAlbumDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  const existing = await new Promise<StoredPhotoRecord | undefined>((resolve, reject) => {
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result as StoredPhotoRecord | undefined);
    req.onerror = () => reject(req.error);
  });
  if (existing) {
    const updated: StoredPhotoRecord = {
      ...existing,
      title: cleanTitle,
      creator: cleanCreator,
    };
    if (cleanAlbum) {
      updated.album = cleanAlbum;
    } else {
      delete updated.album;
    }
    if (extra) {
      if (extra.description !== undefined) {
        const cleanDesc = sanitizeWallpaperText(extra.description, 320);
        if (cleanDesc) updated.description = cleanDesc;
        else delete updated.description;
      }
      if (extra.locationLabel !== undefined) {
        const prevLoc = sanitizeWallpaperText(existing.locationLabel, 100);
        const cleanLoc = sanitizeWallpaperText(extra.locationLabel, 100);
        if (cleanLoc) updated.locationLabel = cleanLoc;
        else delete updated.locationLabel;
        if (extra.locationLabelOverridden === true) {
          updated.locationLabelOverridden = true;
        } else if (extra.locationLabelOverridden === false) {
          delete updated.locationLabelOverridden;
        } else if (cleanLoc !== prevLoc) {
          updated.locationLabelOverridden = true;
        }
      }
      if (extra.latitude !== undefined || extra.longitude !== undefined) {
        const prevHasCoords =
          typeof existing.latitude === 'number' &&
          Number.isFinite(existing.latitude) &&
          typeof existing.longitude === 'number' &&
          Number.isFinite(existing.longitude);
        const nextHasCoords =
          typeof extra.latitude === 'number' &&
          Number.isFinite(extra.latitude) &&
          typeof extra.longitude === 'number' &&
          Number.isFinite(extra.longitude);
        const coordsChanged =
          prevHasCoords !== nextHasCoords ||
          (prevHasCoords &&
            nextHasCoords &&
            (Math.abs(existing.latitude! - extra.latitude!) > 1e-6 ||
              Math.abs(existing.longitude! - extra.longitude!) > 1e-6));
        if (nextHasCoords) {
          updated.latitude = extra.latitude as number;
          updated.longitude = extra.longitude as number;
        } else {
          delete updated.latitude;
          delete updated.longitude;
        }
        if (extra.coordsOverridden === true) {
          updated.coordsOverridden = true;
        } else if (extra.coordsOverridden === false) {
          delete updated.coordsOverridden;
        } else if (coordsChanged) {
          updated.coordsOverridden = true;
        }
      }
    }
    store.put(updated);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearLocalAlbumPhotos(): Promise<void> {
  for (const url of activeBlobUrls.values()) {
    URL.revokeObjectURL(url);
  }
  activeBlobUrls.clear();
  for (const url of activeThumbUrls.values()) {
    URL.revokeObjectURL(url);
  }
  activeThumbUrls.clear();
  notifyLocalPhotoListeners();
  const db = await openAlbumDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  tx.objectStore(STORE_NAME).clear();
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
