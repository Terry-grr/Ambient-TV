export const EQUIRECT_MIN_SOURCE_WIDTH = 7680;
export const EQUIRECT_MIN_SOURCE_HEIGHT = 3840;
export const OUTPUT_CROP_WIDTH = 1920;
export const OUTPUT_CROP_HEIGHT = 1080;

const CROP_REF_PREFIX = 'ph-crop://';
const VALID_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,120}$/i;

export function makePolyHavenCropRef(slug: string): string {
  const clean = slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return `${CROP_REF_PREFIX}${clean}`;
}

export function isPolyHavenCropRef(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed.startsWith(CROP_REF_PREFIX)) return false;
  return VALID_SLUG_RE.test(trimmed.slice(CROP_REF_PREFIX.length));
}

export function parsePolyHavenCropSlug(raw?: string | null): string | null {
  if (!isPolyHavenCropRef(raw)) return null;
  return raw!.trim().slice(CROP_REF_PREFIX.length);
}

export function isPolyHavenSphereRenderUrl(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const lower = raw.trim().toLowerCase();
  return (
    lower.includes('cdn.polyhaven.com/asset_img/primary/') ||
    lower.includes('cdn.polyhaven.com/asset_img/thumbs/')
  );
}

export function isPolyHavenTonemappedUrl(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const lower = raw.trim().toLowerCase();
  return (
    lower.includes('dl.polyhaven.org/') &&
    lower.includes('/tonemapped')
  );
}

export function extractPolyHavenSlug(url?: string | null, sourceUrl?: string | null): string | null {
  if (typeof sourceUrl === 'string') {
    const m = sourceUrl.match(/polyhaven\.com\/a\/([a-z0-9_-]+)/i);
    if (m?.[1] && VALID_SLUG_RE.test(m[1])) return m[1];
  }
  if (typeof url === 'string') {
    const m = url.match(/Tonemapped(?:%20|\s)+JPG\/([a-z0-9_-]+)\.(?:jpe?g|png|webp)/i);
    if (m?.[1] && VALID_SLUG_RE.test(m[1])) return m[1];
  }
  return null;
}

export function buildPolyHavenTonemappedUrl(slug: string): string {
  return `https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/${encodeURIComponent(
    slug
  )}.jpg`;
}

export function isValidEquirectangularSize(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return false;
  if (width < EQUIRECT_MIN_SOURCE_WIDTH || height < EQUIRECT_MIN_SOURCE_HEIGHT) return false;
  const ratio = width / height;
  return ratio >= 1.85 && ratio <= 2.15;
}

function parseJpegSofDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    while (i < bytes.length && bytes[i] === 0xff) i += 1;
    if (i >= bytes.length) break;
    const marker = bytes[i];
    i += 1;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (i + 1 >= bytes.length) break;
    const segLen = (bytes[i] << 8) | bytes[i + 1];
    if (segLen < 2) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && i + 6 < bytes.length) {
      const height = (bytes[i + 3] << 8) | bytes[i + 4];
      const width = (bytes[i + 5] << 8) | bytes[i + 6];
      if (width > 0 && height > 0) {
        return { width, height };
      }
      return null;
    }
    i += segLen;
  }
  return null;
}

/**
 * Reads just the first 128 KB of a remote JPEG via HTTP Range to verify
 * 8K equirectangular dimensions before committing to a multi-MB download.
 */
export async function probeRemoteJpegDimensionsRange(
  url: string,
  timeoutMs = 5000
): Promise<{ width: number; height: number } | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Range: 'bytes=0-131071' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return parseJpegSofDimensions(new Uint8Array(buf));
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

let maxConcurrentEquirectCrops = 1;
let activeEquirectCrops = 0;
const equirectWaitQueue: Array<() => void> = [];

export function setMaxConcurrentEquirectCrops(limit: number): void {
  maxConcurrentEquirectCrops = Math.max(1, Math.min(4, Math.floor(limit)));
}

function acquireEquirectSlot(signal?: AbortSignal): Promise<() => void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  if (activeEquirectCrops < maxConcurrentEquirectCrops) {
    activeEquirectCrops += 1;
    let released = false;
    return Promise.resolve(() => {
      if (released) return;
      released = true;
      activeEquirectCrops = Math.max(0, activeEquirectCrops - 1);
      const next = equirectWaitQueue.shift();
      if (next) next();
    });
  }
  return new Promise<() => void>((resolve, reject) => {
    const start = () => {
      signal?.removeEventListener('abort', onAbort);
      activeEquirectCrops += 1;
      let released = false;
      resolve(() => {
        if (released) return;
        released = true;
        activeEquirectCrops = Math.max(0, activeEquirectCrops - 1);
        const next = equirectWaitQueue.shift();
        if (next) next();
      });
    };
    const onAbort = () => {
      const idx = equirectWaitQueue.indexOf(start);
      if (idx >= 0) equirectWaitQueue.splice(idx, 1);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    equirectWaitQueue.push(start);
  });
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

async function decodeEquirectSource(
  url: string,
  timeoutMs = 22000,
  signal?: AbortSignal
): Promise<{ source: ImageBitmap | HTMLImageElement; width: number; height: number; close: () => void }> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  if (typeof createImageBitmap === 'function') {
    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const bitmap = await createImageBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const onAbort = () => {
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      img.removeAttribute('src');
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Image load timeout'));
    }, timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({
          source: img,
          width: img.naturalWidth,
          height: img.naturalHeight,
          close: () => {
            img.removeAttribute('src');
          },
        });
      } else {
        reject(new Error('Zero image dimensions'));
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Image load failed'));
    };
    img.src = url;
  });
}

function selectOptimalHorizonFraming(
  source: ImageBitmap | HTMLImageElement
): { yawRad: number; pitchRad: number } {
  const W = 160;
  const H = 80;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { yawRad: 0, pitchRad: (4 * Math.PI) / 180 };

  ctx.drawImage(source, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);
  canvas.width = 1;
  canvas.height = 1;

  // Horizon band (-26deg to +34deg -> y from ~31% down to ~64% down)
  const yTop = Math.floor(H * 0.28);
  const yMid = Math.floor(H * 0.49);
  const yBot = Math.floor(H * 0.66);

  // Check if ground below horizon is mostly dark (night / starfield scene)
  let lowerLumSum = 0;
  let lowerCount = 0;
  for (let y = yMid; y < yBot; y += 1) {
    for (let x = 0; x < W; x += 2) {
      const idx = (y * W + x) * 4;
      lowerLumSum += (data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114) / 255;
      lowerCount += 1;
    }
  }
  const avgGroundLum = lowerCount > 0 ? lowerLumSum / lowerCount : 0.3;
  const pitchDeg = avgGroundLum < 0.09 ? 10 : 4;
  const pitchRad = (pitchDeg * Math.PI) / 180;

  // Score 8 horizontal windows (~92deg wide -> ~41 cols on 160px width)
  const halfSpan = Math.floor((W * 92) / 360 / 2);
  let bestYawRad = 0;
  let bestScore = -Infinity;

  for (let step = 0; step < 8; step += 1) {
    const centerX = Math.round((step / 8) * W) % W;
    let edgeEnergy = 0;
    let colorEnergy = 0;
    let skyDetail = 0;
    let groundDetail = 0;
    let blownPixels = 0;
    let count = 0;

    for (let y = yTop; y < yBot; y += 1) {
      const isSky = y < yMid;
      for (let dx = -halfSpan; dx <= halfSpan; dx += 1) {
        const x = (centerX + dx + W) % W;
        const xNext = (x + 1) % W;
        const idx = (y * W + x) * 4;
        const idxR = (y * W + xNext) * 4;
        const idxD = (Math.min(H - 1, y + 1) * W + x) * 4;

        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
        const lumR = (data[idxR] * 0.299 + data[idxR + 1] * 0.587 + data[idxR + 2] * 0.114) / 255;
        const lumD = (data[idxD] * 0.299 + data[idxD + 1] * 0.587 + data[idxD + 2] * 0.114) / 255;

        const grad = Math.abs(lum - lumR) + Math.abs(lum - lumD);
        edgeEnergy += grad;
        if (isSky) skyDetail += grad;
        else groundDetail += grad;

        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        colorEnergy += (maxC - minC) / 255;

        if (r > 248 && g > 246 && b > 242) {
          blownPixels += 1;
        }
        count += 1;
      }
    }

    if (count === 0) continue;
    const meanEdge = edgeEnergy / count;
    const meanColor = colorEnergy / count;
    const blownFraction = blownPixels / count;
    const balanceBonus =
      Math.min(skyDetail, groundDetail) / Math.max(0.0001, Math.max(skyDetail, groundDetail));
    // Slight preference for 0deg photographer forward view on close ties
    const forwardTieBreaker = step === 0 ? 0.015 : 0;

    const score =
      meanEdge * 2.4 +
      meanColor * 0.9 +
      balanceBonus * 0.35 -
      Math.max(0, blownFraction - 0.03) * 3.0 +
      forwardTieBreaker;

    if (score > bestScore) {
      bestScore = score;
      // Map [0..W) to [-pi..pi)
      bestYawRad = (centerX / W) * 2 * Math.PI - Math.PI;
    }
  }

  return { yawRad: bestYawRad, pitchRad };
}

export interface EquirectCropOutput {
  blob: Blob;
  previewDataUrl: string;
  width: number;
  height: number;
}

export async function cropEquirectangularTo1080p(
  url: string,
  signal?: AbortSignal
): Promise<EquirectCropOutput | null> {
  let releaseSlot: (() => void) | null = null;
  let decoded: Awaited<ReturnType<typeof decodeEquirectSource>> | null = null;
  try {
    releaseSlot = await acquireEquirectSlot(signal);
    decoded = await decodeEquirectSource(url, 22000, signal);
    const srcW = decoded.width;
    const srcH = decoded.height;
    if (!isValidEquirectangularSize(srcW, srcH)) {
      return null;
    }

    const { yawRad, pitchRad } = selectOptimalHorizonFraming(decoded.source);

    // 92 degree horizontal FOV rectilinear pinhole camera
    const outW = OUTPUT_CROP_WIDTH;
    const outH = OUTPUT_CROP_HEIGHT;
    const tanHalfH = Math.tan((46 * Math.PI) / 180);
    const tanHalfV = tanHalfH * (outH / outW);
    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);

    // Compute exact vertical equirectangular band needed by the camera rays (+2% margin)
    const cornerTopLat = Math.atan2(tanHalfV * cosP + sinP, cosP - tanHalfV * sinP);
    const topCenterLat = Math.atan2(tanHalfV * cosP + sinP, cosP - tanHalfV * sinP);
    const minLatEdge = Math.atan2(
      -tanHalfV * cosP + sinP,
      Math.sqrt(tanHalfH * tanHalfH + (cosP + tanHalfV * sinP) * (cosP + tanHalfV * sinP))
    );
    const maxLatCenter = Math.atan2(tanHalfV * cosP + sinP, cosP - tanHalfV * sinP);
    const minLatCenter = Math.atan2(-tanHalfV * cosP + sinP, cosP + tanHalfV * sinP);
    const maxLat = Math.min(Math.PI * 0.49, Math.max(cornerTopLat, topCenterLat, maxLatCenter) + 0.03);
    const minLat = Math.max(-Math.PI * 0.49, Math.min(minLatEdge, minLatCenter) - 0.03);
    const invPi = 1 / Math.PI;
    const stripY = Math.max(0, Math.floor((0.5 - maxLat * invPi) * (srcH - 1)) - 2);
    const stripEnd = Math.min(srcH, Math.ceil((0.5 - minLat * invPi) * (srcH - 1)) + 3);
    const stripH = Math.max(16, stripEnd - stripY);

    const stripCanvas = document.createElement('canvas');
    stripCanvas.width = srcW;
    stripCanvas.height = stripH;
    const stripCtx = stripCanvas.getContext('2d', { willReadFrequently: true });
    if (!stripCtx) return null;

    stripCtx.drawImage(decoded.source, 0, stripY, srcW, stripH, 0, 0, srcW, stripH);
    decoded.close();
    decoded = null;

    if (signal?.aborted) return null;

    let srcData: Uint8ClampedArray | null = stripCtx.getImageData(0, 0, srcW, stripH).data;
    // Free strip canvas bitmap right after copying pixel buffer
    stripCanvas.width = 1;
    stripCanvas.height = 1;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) {
      srcData = null;
      return null;
    }

    const outImg = outCtx.createImageData(outW, outH);
    const dst = outImg.data;

    const nxArr = new Float32Array(outW);
    for (let x = 0; x < outW; x += 1) {
      nxArr[x] = (((2 * x + 1) / outW) - 1) * tanHalfH;
    }

    const invTwoPi = 1 / (2 * Math.PI);
    const maxSrcRow = stripH - 1;
    const srcHm1 = srcH - 1;
    const pixels = srcData;

    let sliceStart = typeof performance !== 'undefined' ? performance.now() : Date.now();

    for (let y = 0; y < outH; y += 1) {
      const ny = (1 - (2 * y + 1) / outH) * tanHalfV;
      const yRot = ny * cosP + sinP;
      const zRot = cosP - ny * sinP;
      const zRotSq = zRot * zRot;
      const dstRowBase = y * outW * 4;

      for (let x = 0; x < outW; x += 1) {
        const xRot = nxArr[x];
        const lon = yawRad + Math.atan2(xRot, zRot);
        const horiz = Math.sqrt(xRot * xRot + zRotSq);
        const lat = Math.atan2(yRot, horiz);

        let uNorm = (lon * invTwoPi + 0.5) % 1;
        if (uNorm < 0) uNorm += 1;
        const u = uNorm * srcW;

        const fullV = (0.5 - lat * invPi) * srcHm1;
        let v = fullV - stripY;
        if (v < 0) v = 0;
        else if (v > maxSrcRow) v = maxSrcRow;

        const u0 = Math.floor(u) % srcW;
        const u1 = u0 + 1 < srcW ? u0 + 1 : 0;
        const v0 = Math.floor(v);
        const v1 = v0 + 1 < stripH ? v0 + 1 : v0;

        const fu = u - u0;
        const fv = v - v0;
        const ifu = 1 - fu;
        const ifv = 1 - fv;

        const w00 = ifu * ifv;
        const w10 = fu * ifv;
        const w01 = ifu * fv;
        const w11 = fu * fv;

        const row0 = v0 * srcW;
        const row1 = v1 * srcW;
        const i00 = (row0 + u0) * 4;
        const i10 = (row0 + u1) * 4;
        const i01 = (row1 + u0) * 4;
        const i11 = (row1 + u1) * 4;

        const outIdx = dstRowBase + x * 4;
        dst[outIdx] = (pixels[i00] * w00 + pixels[i10] * w10 + pixels[i01] * w01 + pixels[i11] * w11) | 0;
        dst[outIdx + 1] = (pixels[i00 + 1] * w00 + pixels[i10 + 1] * w10 + pixels[i01 + 1] * w01 + pixels[i11 + 1] * w11) | 0;
        dst[outIdx + 2] = (pixels[i00 + 2] * w00 + pixels[i10 + 2] * w10 + pixels[i01 + 2] * w01 + pixels[i11 + 2] * w11) | 0;
        dst[outIdx + 3] = 255;
      }

      // Yield every ~10ms so TV D-pad & UI rendering stay responsive with zero frame stalls
      if ((y & 7) === 7) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - sliceStart >= 10) {
          await yieldToEventLoop();
          if (signal?.aborted) {
            srcData = null;
            outCanvas.width = 1;
            outCanvas.height = 1;
            return null;
          }
          sliceStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
        }
      }
    }

    // Release 8K source strip buffer immediately before encoding JPEG outputs
    srcData = null;

    outCtx.putImageData(outImg, 0, 0);

    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = 640;
    previewCanvas.height = 360;
    const pCtx = previewCanvas.getContext('2d');
    let previewDataUrl = '';
    if (pCtx) {
      pCtx.drawImage(outCanvas, 0, 0, 640, 360);
      previewDataUrl = previewCanvas.toDataURL('image/jpeg', 0.82);
    }
    previewCanvas.width = 1;
    previewCanvas.height = 1;

    const blob = await new Promise<Blob | null>((resolve) =>
      outCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
    );
    if (!blob) {
      outCanvas.width = 1;
      outCanvas.height = 1;
      return null;
    }

    if (!previewDataUrl) {
      previewDataUrl = outCanvas.toDataURL('image/jpeg', 0.72);
    }
    outCanvas.width = 1;
    outCanvas.height = 1;

    return {
      blob,
      previewDataUrl,
      width: outW,
      height: outH,
    };
  } catch {
    return null;
  } finally {
    if (decoded) {
      decoded.close();
    }
    if (releaseSlot) {
      releaseSlot();
    }
  }
}
