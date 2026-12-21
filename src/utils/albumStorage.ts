import { WallpaperItem } from '../types/launcher';
import {
  buildPolyHavenTonemappedUrl,
  cropEquirectangularTo1080p,
  isPolyHavenCropRef,
  makePolyHavenCropRef,
  parsePolyHavenCropSlug,
} from './equirectCrop';

const DB_NAME = 'ambient_tv_launcher_albums';
const STORE_NAME = 'local_photos';
const CROPS_STORE_NAME = 'panorama_crops';
const DB_VERSION = 3;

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

function openAlbumDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(CROPS_STORE_NAME)) {
        db.createObjectStore(CROPS_STORE_NAME, { keyPath: 'slug' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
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
      try {
        bitmap = await createImageBitmap(sourceBlob, {
          resizeWidth: 720,
          resizeQuality: 'medium',
        } as ImageBitmapOptions);
      } catch {
        bitmap = await createImageBitmap(sourceBlob);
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
  const imageFiles = Array.from(files).filter((file) =>
    ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())
  );
  if (imageFiles.length === 0) return [];

  const metaTitle = sanitizeWallpaperText(meta?.title, 80);
  const metaAuthor = sanitizeWallpaperText(meta?.author, 64);
  const metaAlbum = normalizeAlbumName(meta?.album);

  // Pre-generate thumbnails before opening readwrite IndexedDB transaction (IDB transactions auto-close across awaits)
  const prepared: Array<{
    id: string;
    title: string;
    creator: string;
    relativeFolder: string;
    fileName: string;
    file: File;
    thumbBlob?: Blob;
    createdAt: number;
  }> = [];

  for (let idx = 0; idx < imageFiles.length; idx += 1) {
    const file = imageFiles[idx];
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const relativeFolder =
      'webkitRelativePath' in file &&
      typeof file.webkitRelativePath === 'string' &&
      file.webkitRelativePath.includes('/')
        ? sanitizeWallpaperText(file.webkitRelativePath.split('/')[0], 64) || 'Device Album'
        : 'Device Album';

    const title = metaTitle
      ? imageFiles.length === 1
        ? metaTitle
        : `${metaTitle} (${idx + 1})`
      : sanitizeWallpaperText(cleanFileName(file.name), 80) || 'Local Album Photo';
    const creator = metaAuthor || relativeFolder;
    const thumbBlob = await createCompactThumbnailBlob(file);
    prepared.push({
      id,
      title,
      creator,
      relativeFolder,
      fileName: file.name,
      file,
      thumbBlob,
      createdAt: Date.now() + idx,
    });
  }

  const db = await openAlbumDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  const createdItems: WallpaperItem[] = [];

  for (const item of prepared) {
    const record: StoredPhotoRecord = {
      id: item.id,
      title: item.title,
      creator: item.creator,
      ...(metaAlbum ? { album: metaAlbum } : {}),
      blob: item.file,
      ...(item.thumbBlob ? { thumbBlob: item.thumbBlob } : {}),
      createdAt: item.createdAt,
    };
    store.put(record);
    if (item.thumbBlob) {
      registerThumbBlobUrl(item.id, item.thumbBlob);
    }
    touchFullResBlobUrl(item.id, item.file);
    createdItems.push({
      id: item.id,
      title: item.title,
      creator: item.creator,
      ...(metaAlbum ? { album: metaAlbum } : {}),
      sourceUrl: `local-album://${encodeURIComponent(item.relativeFolder)}/${encodeURIComponent(item.fileName)}`,
      imageUrl: makeLocalPhotoRef(item.id),
      sourceType: 'local-album',
    });
  }

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  notifyLocalPhotoListeners();
  return createdItems;
}

export async function loadLocalAlbumWallpapers(): Promise<WallpaperItem[]> {
  try {
    const db = await openAlbumDb();
    const itemsWithOrder: Array<{ createdAt: number; item: WallpaperItem }> = [];
    const backfillIds: string[] = [];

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
          const album = normalizeAlbumName(rec.album);
          itemsWithOrder.push({
            createdAt: rec.createdAt,
            item: {
              id: rec.id,
              title: rec.title,
              creator: rec.creator,
              ...(album ? { album } : {}),
              sourceUrl: `local-album://${encodeURIComponent(rec.creator)}/${encodeURIComponent(rec.title)}`,
              imageUrl: makeLocalPhotoRef(rec.id),
              sourceType: 'local-album' as const,
            },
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
    return itemsWithOrder.map((entry) => entry.item);
  } catch {
    return [];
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
  album?: string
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
