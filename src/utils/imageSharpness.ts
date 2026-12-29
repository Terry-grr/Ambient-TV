import { WallpaperItem } from '../types/launcher';
import { isNativeAndroidPlatform } from '../services/nativeApps';
import { analyzeAndroidImageSharpness } from '../services/systemSettings';
import { isSafeHttpUrl } from './urlValidation';

export const SHARPNESS_SCAN_STORAGE_KEY = 'ambient_tv_sharpness_scan_v1';

// Native 1:1 dual-scale 3x3 Laplacian variance thresholds (8-bit BT.601 luma).
// Comparing native 1:1 pixels against a 2x downsampled copy catches soft/upscaled
// high-resolution images that look sharper only after shrinking.
export const SHARPNESS_NATIVE_VERY_SOFT_THRESHOLD = 28;
export const SHARPNESS_NATIVE_SOFT_THRESHOLD = 65;
export const SHARPNESS_UPSCALE_RATIO_THRESHOLD = 0.42;
export const SHARPNESS_UPSCALE_NATIVE_CAP = 220;

export type SharpnessStatus = 'sharp' | 'blurry' | 'unchecked';
export type SharpnessTier = 'sharp' | 'soft' | 'very-soft' | 'upscaled' | 'unchecked';
export type BlurryTier = 'soft' | 'very-soft' | 'upscaled';
export type SharpnessLevel = 'gentle' | 'balanced' | 'strict';

export interface SharpnessLevelPreset {
  id: SharpnessLevel;
  label: string;
  description: string;
  verySoft: number;
  soft: number;
  upscaleRatio: number;
  upscaleNativeCap: number;
  darkPeakMin: number;
  darkRatioMin: number;
  darkUpscaleRatio: number;
  darkUpscaleCap: number;
}

// Strict is intentionally very aggressive so likely-soft, smeared, hazy, or
// moderately upscaled photos are surfaced for manual review with preview.
export const SHARPNESS_LEVELS: ReadonlyArray<SharpnessLevelPreset> = [
  {
    id: 'gentle',
    label: 'Gentle',
    description: 'Only clearly blurry or heavily upscaled photos.',
    verySoft: 20,
    soft: 42,
    upscaleRatio: 0.36,
    upscaleNativeCap: 160,
    darkPeakMin: 24,
    darkRatioMin: 0.58,
    darkUpscaleRatio: 0.3,
    darkUpscaleCap: 110,
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Default dual-scale check for soft and upscaled photos.',
    verySoft: SHARPNESS_NATIVE_VERY_SOFT_THRESHOLD,
    soft: SHARPNESS_NATIVE_SOFT_THRESHOLD,
    upscaleRatio: SHARPNESS_UPSCALE_RATIO_THRESHOLD,
    upscaleNativeCap: SHARPNESS_UPSCALE_NATIVE_CAP,
    darkPeakMin: 30,
    darkRatioMin: 0.65,
    darkUpscaleRatio: 0.35,
    darkUpscaleCap: 140,
  },
  {
    id: 'strict',
    label: 'Strict',
    description: 'Very aggressive: flags even likely-soft or mildly upscaled photos.',
    verySoft: 75,
    soft: 165,
    upscaleRatio: 0.65,
    upscaleNativeCap: 460,
    darkPeakMin: 58,
    darkRatioMin: 0.8,
    darkUpscaleRatio: 0.55,
    darkUpscaleCap: 280,
  },
];

export const SHARPNESS_PRESET_MAP: Record<SharpnessLevel, SharpnessLevelPreset> = {
  gentle: SHARPNESS_LEVELS[0],
  balanced: SHARPNESS_LEVELS[1],
  strict: SHARPNESS_LEVELS[2],
};

export function normalizeSharpnessLevel(raw: unknown): SharpnessLevel {
  return raw === 'gentle' || raw === 'strict' ? raw : 'balanced';
}

export interface SharpnessAssessment {
  id: string;
  status: SharpnessStatus;
  tier: SharpnessTier;
  score: number | null;
  blurRatio?: number | null;
  isDarkScene?: boolean;
}

export interface BlurryWallpaperCandidate {
  item: WallpaperItem;
  tier: BlurryTier;
  score: number;
  blurRatio?: number | null;
}

export interface SharpnessScanState {
  completed: boolean;
  bannerDismissed: boolean;
  completedAt: number | null;
  lastBlurryCount: number;
  level: SharpnessLevel;
}

export interface SharpnessAnalyzeOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  concurrency?: number;
  level?: SharpnessLevel;
  onProgress?: (checked: number, total: number, blurrySoFar: number) => void;
}

const NATIVE_CROP_MAX_W = 768;
const NATIVE_CROP_MAX_H = 432;
const NATIVE_CROP_MIN_W = 128;
const NATIVE_CROP_MIN_H = 72;
const ACTIVE_PATCH_STD_MIN = 6.0;
const ACTIVE_PATCH_LAP_MIN = 4.0;
const DARK_PATCH_LUMA_MAX = 42.0;
const DEFAULT_TIMEOUT_MS = 6000;
const DEFAULT_CONCURRENCY = 3;

export function readSharpnessScanState(): SharpnessScanState {
  const fallback: SharpnessScanState = {
    completed: false,
    bannerDismissed: false,
    completedAt: null,
    lastBlurryCount: 0,
    level: 'balanced',
  };
  try {
    if (typeof window === 'undefined') {
      return fallback;
    }
    const raw = window.localStorage.getItem(SHARPNESS_SCAN_STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<SharpnessScanState>;
    return {
      completed: Boolean(parsed.completed),
      bannerDismissed: Boolean(parsed.bannerDismissed),
      completedAt:
        typeof parsed.completedAt === 'number' && Number.isFinite(parsed.completedAt)
          ? parsed.completedAt
          : null,
      lastBlurryCount:
        typeof parsed.lastBlurryCount === 'number' && Number.isFinite(parsed.lastBlurryCount)
          ? parsed.lastBlurryCount
          : 0,
      level: normalizeSharpnessLevel(parsed.level),
    };
  } catch {
    return fallback;
  }
}

function writeSharpnessScanState(next: SharpnessScanState): SharpnessScanState {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SHARPNESS_SCAN_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota/privacy errors
  }
  return next;
}

export function markSharpnessScanCompleted(
  lastBlurryCount: number,
  level?: SharpnessLevel
): SharpnessScanState {
  const current = readSharpnessScanState();
  return writeSharpnessScanState({
    completed: true,
    bannerDismissed: true,
    completedAt: Date.now(),
    lastBlurryCount,
    level: level ?? current.level,
  });
}

export function setSharpnessScanLevel(level: SharpnessLevel): SharpnessScanState {
  const current = readSharpnessScanState();
  return writeSharpnessScanState({
    ...current,
    level: normalizeSharpnessLevel(level),
  });
}

export function dismissSharpnessScanBanner(): SharpnessScanState {
  const current = readSharpnessScanState();
  return writeSharpnessScanState({
    ...current,
    bannerDismissed: true,
  });
}

export function classifySharpnessMetrics(
  score: number,
  blurRatio: number,
  level: SharpnessLevel = 'balanced',
  isDarkScene = false
): { status: SharpnessStatus; tier: SharpnessTier } {
  const preset = SHARPNESS_PRESET_MAP[level] ?? SHARPNESS_PRESET_MAP.balanced;
  if (isDarkScene) {
    if (score >= preset.darkPeakMin && blurRatio >= preset.darkRatioMin) {
      return { status: 'sharp', tier: 'sharp' };
    }
    if (score < preset.verySoft * 0.65) {
      return { status: 'blurry', tier: 'very-soft' };
    }
    if (blurRatio < preset.darkUpscaleRatio && score < preset.darkUpscaleCap) {
      return { status: 'blurry', tier: 'upscaled' };
    }
    if (level === 'strict' && score < preset.soft * 0.6) {
      return { status: 'blurry', tier: 'soft' };
    }
    return { status: 'sharp', tier: 'sharp' };
  }

  if (score < preset.verySoft) {
    return { status: 'blurry', tier: 'very-soft' };
  }
  if (blurRatio < preset.upscaleRatio && score < preset.upscaleNativeCap) {
    return { status: 'blurry', tier: 'upscaled' };
  }
  if (score < preset.soft) {
    return { status: 'blurry', tier: 'soft' };
  }
  return { status: 'sharp', tier: 'sharp' };
}

interface PatchMetrics {
  meanLuma: number;
  lumaStd: number;
  lapNative: number;
  lapHalf: number;
  ratio: number;
}

function computeLaplacianVariance(
  gray: Float32Array,
  stride: number,
  xStart: number,
  yStart: number,
  xEnd: number,
  yEnd: number
): number {
  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = yStart; y < yEnd; y++) {
    const rowOff = y * stride;
    const upOff = rowOff - stride;
    const downOff = rowOff + stride;
    for (let x = xStart; x < xEnd; x++) {
      const lap =
        4 * gray[rowOff + x] -
        gray[upOff + x] -
        gray[downOff + x] -
        gray[rowOff + x - 1] -
        gray[rowOff + x + 1];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }

  if (count === 0) return 0;
  const mean = sum / count;
  return Math.max(0, sumSq / count - mean * mean);
}

/**
 * Computes native 1:1 dual-scale sharpness metrics with active-detail patch
 * selection and dark space/sky protection.
 */
function evaluateDualScaleSharpness(
  imageData: Uint8ClampedArray,
  width: number,
  height: number,
  level: SharpnessLevel = 'balanced'
): {
  status: SharpnessStatus;
  tier: SharpnessTier;
  score: number;
  blurRatio: number;
  isDarkScene: boolean;
} {
  const totalPixels = width * height;
  if (
    width < NATIVE_CROP_MIN_W ||
    height < NATIVE_CROP_MIN_H ||
    imageData.length < totalPixels * 4
  ) {
    return { status: 'unchecked', tier: 'unchecked', score: 0, blurRatio: 1, isDarkScene: false };
  }

  const gray = new Float32Array(totalPixels);
  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    gray[i] =
      0.299 * imageData[p] +
      0.587 * imageData[p + 1] +
      0.114 * imageData[p + 2];
  }

  // Exact 2x box-downsampled copy of the same native pixels
  const halfW = Math.floor(width / 2);
  const halfH = Math.floor(height / 2);
  const halfGray = new Float32Array(halfW * halfH);
  for (let y = 0; y < halfH; y++) {
    const sy = y * 2;
    const row0 = sy * width;
    const row1 = row0 + width;
    const dRow = y * halfW;
    for (let x = 0; x < halfW; x++) {
      const sx = x * 2;
      halfGray[dRow + x] =
        0.25 *
        (gray[row0 + sx] +
          gray[row0 + sx + 1] +
          gray[row1 + sx] +
          gray[row1 + sx + 1]);
    }
  }

  const cols = Math.max(2, Math.min(6, Math.floor((width - 2) / 64)));
  const rows = Math.max(2, Math.min(4, Math.floor((height - 2) / 48)));
  const innerW = width - 2;
  const innerH = height - 2;

  const allPatches: PatchMetrics[] = [];
  let darkPatchCount = 0;

  for (let r = 0; r < rows; r++) {
    const yStart = 1 + Math.floor((r * innerH) / rows);
    const yEnd = 1 + Math.floor(((r + 1) * innerH) / rows);
    const hyStart = Math.max(1, Math.floor(yStart / 2));
    const hyEnd = Math.min(halfH - 1, Math.floor(yEnd / 2));
    if (hyEnd <= hyStart) continue;

    for (let c = 0; c < cols; c++) {
      const xStart = 1 + Math.floor((c * innerW) / cols);
      const xEnd = 1 + Math.floor(((c + 1) * innerW) / cols);
      const hxStart = Math.max(1, Math.floor(xStart / 2));
      const hxEnd = Math.min(halfW - 1, Math.floor(xEnd / 2));
      if (hxEnd <= hxStart) continue;

      let lSum = 0;
      let lSumSq = 0;
      let lCount = 0;
      for (let y = yStart; y < yEnd; y++) {
        const off = y * width;
        for (let x = xStart; x < xEnd; x++) {
          const v = gray[off + x];
          lSum += v;
          lSumSq += v * v;
          lCount++;
        }
      }
      if (lCount === 0) continue;
      const meanLuma = lSum / lCount;
      const lumaStd = Math.sqrt(Math.max(0, lSumSq / lCount - meanLuma * meanLuma));
      if (meanLuma < DARK_PATCH_LUMA_MAX) darkPatchCount++;

      const lapNative = computeLaplacianVariance(gray, width, xStart, yStart, xEnd, yEnd);
      const lapHalf = computeLaplacianVariance(
        halfGray,
        halfW,
        hxStart,
        hyStart,
        hxEnd,
        hyEnd
      );
      const ratio = lapNative / (lapHalf + 1.0);

      allPatches.push({ meanLuma, lumaStd, lapNative, lapHalf, ratio });
    }
  }

  if (allPatches.length === 0) {
    return { status: 'unchecked', tier: 'unchecked', score: 0, blurRatio: 1, isDarkScene: false };
  }

  const preset = SHARPNESS_PRESET_MAP[level] ?? SHARPNESS_PRESET_MAP.balanced;
  const isDarkScene = darkPatchCount / allPatches.length >= 0.5;
  const activePatches = allPatches.filter(
    (p) => p.lumaStd >= ACTIVE_PATCH_STD_MIN || p.lapNative >= ACTIVE_PATCH_LAP_MIN
  );

  // Protect crisp dark space/night-sky scenes where only small pockets hold stars or nebula cores
  if (isDarkScene) {
    if (activePatches.length === 0) {
      return { status: 'sharp', tier: 'sharp', score: 0, blurRatio: 1, isDarkScene: true };
    }
    const byNative = activePatches.slice().sort((a, b) => b.lapNative - a.lapNative);
    const peak = byNative[0];
    if (peak.lapNative >= preset.darkPeakMin && peak.ratio >= preset.darkRatioMin) {
      return {
        status: 'sharp',
        tier: 'sharp',
        score: Math.round(peak.lapNative * 10) / 10,
        blurRatio: Math.round(peak.ratio * 100) / 100,
        isDarkScene: true,
      };
    }
    const checkCount = Math.min(2, byNative.length);
    let natSum = 0;
    let halfSum = 0;
    for (let i = 0; i < checkCount; i++) {
      natSum += byNative[i].lapNative;
      halfSum += byNative[i].lapHalf;
    }
    const peakNative = natSum / checkCount;
    const peakHalf = halfSum / checkCount;
    const peakRatio = peakNative / (peakHalf + 1.0);
    const cls = classifySharpnessMetrics(peakNative, peakRatio, level, true);
    return {
      status: cls.status,
      tier: cls.tier,
      score: Math.round(peakNative * 10) / 10,
      blurRatio: Math.round(peakRatio * 100) / 100,
      isDarkScene: true,
    };
  }

  // Completely flat non-dark center frame (e.g. blown out or extreme blur)
  if (activePatches.length === 0) {
    return { status: 'blurry', tier: 'very-soft', score: 0, blurRatio: 0, isDarkScene: false };
  }

  activePatches.sort((a, b) => b.lapNative - a.lapNative);
  // Trim the single sharpest outlier patch when enough active patches exist
  // so one JPEG artifact, border, or stray specular glint cannot hide a soft photo.
  const startIdx = activePatches.length >= 6 ? 1 : 0;
  const topCount = Math.max(2, Math.ceil(activePatches.length * 0.25));
  const endIdx = Math.min(activePatches.length, startIdx + topCount);
  const used = Math.max(1, endIdx - startIdx);

  let natSum = 0;
  let halfSum = 0;
  for (let i = startIdx; i < endIdx; i++) {
    natSum += activePatches[i].lapNative;
    halfSum += activePatches[i].lapHalf;
  }
  const nativeScore = natSum / used;
  const halfScore = halfSum / used;
  const blurRatio = nativeScore / (halfScore + 1.0);
  const roundedScore = Math.round(nativeScore * 10) / 10;
  const roundedRatio = Math.round(blurRatio * 100) / 100;
  const cls = classifySharpnessMetrics(nativeScore, blurRatio, level, false);

  return {
    status: cls.status,
    tier: cls.tier,
    score: roundedScore,
    blurRatio: roundedRatio,
    isDarkScene: false,
  };
}

function loadCorsImage(
  url: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';

    let settled = false;
    let timer: number | null = null;

    const cleanup = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      img.onload = null;
      img.onerror = null;
    };

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!result) {
        img.src = '';
      }
      resolve(result);
    };

    const onAbort = () => finish(null);

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    timer = window.setTimeout(() => finish(null), timeoutMs);

    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function measureNativeCropSharpness(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  level: SharpnessLevel = 'balanced'
): {
  status: SharpnessStatus;
  tier: SharpnessTier;
  score: number;
  blurRatio: number;
  isDarkScene: boolean;
} | null {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH || natW < NATIVE_CROP_MIN_W || natH < NATIVE_CROP_MIN_H) {
    return null;
  }

  // Extract a TRUE 1:1 native-resolution center window (zero pre-shrinking!)
  const cropW = Math.min(natW, NATIVE_CROP_MAX_W);
  const cropH = Math.min(natH, NATIVE_CROP_MAX_H);
  const sx = Math.floor((natW - cropW) * 0.5);
  const sy = Math.floor((natH - cropH) * 0.5);

  canvas.width = cropW;
  canvas.height = cropH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  try {
    ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
    const pixels = ctx.getImageData(0, 0, cropW, cropH).data;
    return evaluateDualScaleSharpness(pixels, cropW, cropH, level);
  } catch {
    // Tainted canvas (CORS blocked)
    return null;
  }
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore cleanup errors
  }
}

async function tryNativeAndroidFallback(
  item: WallpaperItem,
  level: SharpnessLevel,
  signal?: AbortSignal
): Promise<SharpnessAssessment | null> {
  if (!isNativeAndroidPlatform() || signal?.aborted) return null;
  if (!item.imageUrl.toLowerCase().startsWith('https://')) return null;

  const nativeRes = await analyzeAndroidImageSharpness(item.imageUrl);
  if (!nativeRes || signal?.aborted) return null;
  if (
    nativeRes.status !== 'unchecked' &&
    typeof nativeRes.score === 'number' &&
    typeof nativeRes.blurRatio === 'number'
  ) {
    const isDark = Boolean(nativeRes.isDarkScene);
    const cls = classifySharpnessMetrics(
      nativeRes.score,
      nativeRes.blurRatio,
      level,
      isDark
    );
    return {
      id: item.id,
      status: cls.status,
      tier: cls.tier,
      score: nativeRes.score,
      blurRatio: nativeRes.blurRatio,
      isDarkScene: isDark,
    };
  }
  return {
    id: item.id,
    status: nativeRes.status,
    tier: nativeRes.tier,
    score: nativeRes.score ?? null,
    blurRatio: nativeRes.blurRatio ?? null,
    isDarkScene: Boolean(nativeRes.isDarkScene),
  };
}

/**
 * Assesses a single remote wallpaper using native 1:1 dual-scale edge analysis.
 * Uses the fast browser canvas path first; when CORS blocks pixel reading on
 * Android TV, falls back to the secure native pixel check. On web preview,
 * unreadable/CORS-blocked images always fail open ('unchecked').
 */
export async function assessImageSharpness(
  item: WallpaperItem,
  options?: { signal?: AbortSignal; timeoutMs?: number; level?: SharpnessLevel },
  sharedCanvas?: HTMLCanvasElement
): Promise<SharpnessAssessment> {
  const level = options?.level ?? readSharpnessScanState().level;
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    !item?.imageUrl ||
    !isSafeHttpUrl(item.imageUrl) ||
    options?.signal?.aborted
  ) {
    return {
      id: item.id,
      status: 'unchecked',
      tier: 'unchecked',
      score: null,
    };
  }

  const img = await loadCorsImage(
    item.imageUrl,
    options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    options?.signal
  );

  if (options?.signal?.aborted) {
    if (img) img.src = '';
    return {
      id: item.id,
      status: 'unchecked',
      tier: 'unchecked',
      score: null,
    };
  }

  if (img) {
    const ownsCanvas = !sharedCanvas;
    const canvas = sharedCanvas ?? document.createElement('canvas');
    try {
      const result = measureNativeCropSharpness(img, canvas, level);
      img.src = '';
      if (result) {
        return {
          id: item.id,
          status: result.status,
          tier: result.tier,
          score: result.score,
          blurRatio: result.blurRatio,
          isDarkScene: result.isDarkScene,
        };
      }
    } finally {
      if (ownsCanvas) {
        releaseCanvas(canvas);
      }
    }
  }

  // CORS blocked or browser load failed -> try native Android TV check if available
  const nativeFallback = await tryNativeAndroidFallback(item, level, options?.signal);
  if (nativeFallback) {
    return nativeFallback;
  }

  return {
    id: item.id,
    status: 'unchecked',
    tier: 'unchecked',
    score: null,
  };
}

function isBlurryTier(tier: SharpnessTier): tier is BlurryTier {
  return tier === 'soft' || tier === 'very-soft' || tier === 'upscaled';
}

/**
 * Batch-checks newly pulled archive candidates and automatically skips blurry ones.
 * Unreadable/CORS-blocked images are kept (fail open).
 */
export async function filterOutBlurryNewWallpapers(
  items: WallpaperItem[],
  options?: SharpnessAnalyzeOptions
): Promise<{
  kept: WallpaperItem[];
  skippedBlurry: BlurryWallpaperCandidate[];
  uncheckedCount: number;
}> {
  if (
    items.length === 0 ||
    typeof window === 'undefined' ||
    typeof document === 'undefined'
  ) {
    return {
      kept: items,
      skippedBlurry: [],
      uncheckedCount: items.length,
    };
  }

  const concurrency = Math.max(
    1,
    Math.min(options?.concurrency ?? DEFAULT_CONCURRENCY, items.length)
  );
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const signal = options?.signal;
  const assessments = new Array<SharpnessAssessment>(items.length);
  let nextIdx = 0;
  let checked = 0;
  let blurryCount = 0;

  const level = options?.level ?? readSharpnessScanState().level;
  const workers = Array.from({ length: concurrency }, async () => {
    const canvas = document.createElement('canvas');
    try {
      while (nextIdx < items.length) {
        if (signal?.aborted) break;
        const idx = nextIdx++;
        const res = await assessImageSharpness(
          items[idx],
          { signal, timeoutMs, level },
          canvas
        );
        assessments[idx] = res;
        checked++;
        if (res.status === 'blurry') blurryCount++;
        options?.onProgress?.(checked, items.length, blurryCount);
      }
    } finally {
      releaseCanvas(canvas);
    }
  });

  await Promise.all(workers);

  const kept: WallpaperItem[] = [];
  const skippedBlurry: BlurryWallpaperCandidate[] = [];
  let uncheckedCount = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const res = assessments[i];
    if (res?.status === 'blurry' && isBlurryTier(res.tier)) {
      skippedBlurry.push({
        item,
        tier: res.tier,
        score: res.score ?? 0,
        blurRatio: res.blurRatio ?? null,
      });
    } else {
      if (!res || res.status === 'unchecked') uncheckedCount++;
      kept.push(item);
    }
  }

  return { kept, skippedBlurry, uncheckedCount };
}

/**
 * Scans existing curated library images and returns flagged soft/upscaled candidates
 * sorted softest-first for manual review.
 */
export async function scanWallpapersSharpness(
  items: WallpaperItem[],
  options?: SharpnessAnalyzeOptions
): Promise<{
  blurry: BlurryWallpaperCandidate[];
  sharpCount: number;
  uncheckedCount: number;
  cancelled: boolean;
}> {
  if (
    items.length === 0 ||
    typeof window === 'undefined' ||
    typeof document === 'undefined'
  ) {
    return {
      blurry: [],
      sharpCount: 0,
      uncheckedCount: items.length,
      cancelled: false,
    };
  }

  const concurrency = Math.max(
    1,
    Math.min(options?.concurrency ?? DEFAULT_CONCURRENCY, items.length)
  );
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const signal = options?.signal;
  const blurry: BlurryWallpaperCandidate[] = [];
  let sharpCount = 0;
  let uncheckedCount = 0;
  let checked = 0;
  let nextIdx = 0;

  const level = options?.level ?? readSharpnessScanState().level;
  const workers = Array.from({ length: concurrency }, async () => {
    const canvas = document.createElement('canvas');
    try {
      while (nextIdx < items.length) {
        if (signal?.aborted) break;
        const idx = nextIdx++;
        const item = items[idx];
        const res = await assessImageSharpness(
          item,
          { signal, timeoutMs, level },
          canvas
        );
        if (signal?.aborted) break;
        checked++;
        if (res.status === 'blurry' && isBlurryTier(res.tier)) {
          blurry.push({
            item,
            tier: res.tier,
            score: res.score ?? 0,
            blurRatio: res.blurRatio ?? null,
          });
        } else if (res.status === 'sharp') {
          sharpCount++;
        } else {
          uncheckedCount++;
        }
        options?.onProgress?.(checked, items.length, blurry.length);
      }
    } finally {
      releaseCanvas(canvas);
    }
  });

  await Promise.all(workers);

  blurry.sort((a, b) => a.score - b.score);

  return {
    blurry,
    sharpCount,
    uncheckedCount,
    cancelled: Boolean(signal?.aborted),
  };
}
