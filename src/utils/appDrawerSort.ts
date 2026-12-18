import { AppDrawerSortMode, AppItem } from '../types/launcher';

export const APP_DRAWER_SORT_LABELS: Record<AppDrawerSortMode, string> = {
  recent: 'Most Recent Used',
  az: 'A–Z',
  za: 'Z–A',
  color: 'Colour',
  default: 'Default',
};

export interface AppColorSignature {
  /** 0 = chromatic hue, 1 = neutral/monochrome */
  bucket: number;
  /** Red-centered rainbow hue 0..360 */
  hue: number;
  sat: number;
  light: number;
}

const colorCache = new Map<string, AppColorSignature>();

export function getAppSortKey(app: Pick<AppItem, 'id' | 'packageName'>): string {
  return app.packageName || app.id;
}

function getIconCacheKey(app: AppItem): string {
  if (!app.iconDataUrl) {
    return `accent:${app.id}:${app.accentColor}`;
  }
  const len = app.iconDataUrl.length;
  return `img:${app.id}:${len}:${app.iconDataUrl.slice(0, 48)}:${app.iconDataUrl.slice(-24)}`;
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  h *= 60;
  return { h, s, l };
}

export function parseHexColorSignature(hex: string): AppColorSignature {
  const clean = hex.trim().replace(/^#/, '');
  let r = 30;
  let g = 41;
  let b = 59;
  if (clean.length === 3) {
    r = Number.parseInt(clean[0] + clean[0], 16) || 0;
    g = Number.parseInt(clean[1] + clean[1], 16) || 0;
    b = Number.parseInt(clean[2] + clean[2], 16) || 0;
  } else if (clean.length >= 6) {
    r = Number.parseInt(clean.slice(0, 2), 16) || 0;
    g = Number.parseInt(clean.slice(2, 4), 16) || 0;
    b = Number.parseInt(clean.slice(4, 6), 16) || 0;
  }
  const { h, s, l } = rgbToHsl(r, g, b);
  const isNeutral = s < 0.14 || l < 0.08 || l > 0.94;
  return {
    bucket: isNeutral ? 1 : 0,
    hue: (h + 15) % 360,
    sat: s,
    light: l,
  };
}

export function getCachedAppColorSignature(app: AppItem): AppColorSignature {
  const key = getIconCacheKey(app);
  const cached = colorCache.get(key);
  if (cached) return cached;
  return parseHexColorSignature(app.accentColor || '#1E293B');
}

async function sampleImageColorSignature(app: AppItem): Promise<AppColorSignature> {
  const fallback = parseHexColorSignature(app.accentColor || '#1E293B');
  if (!app.iconDataUrl || typeof document === 'undefined') {
    return fallback;
  }

  return new Promise<AppColorSignature>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Accumulate 24 hue bins weighted by saturation & mid-brightness vibrancy
        const hueWeights = new Float64Array(24);
        const hueSumH = new Float64Array(24);
        const hueSumS = new Float64Array(24);
        const hueSumL = new Float64Array(24);
        let neutralWeight = 0;
        let neutralLightSum = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 64) continue;
          const { h, s, l } = rgbToHsl(data[i], data[i + 1], data[i + 2]);
          const alphaW = a / 255;

          if (s >= 0.16 && l >= 0.12 && l <= 0.88) {
            const shifted = (h + 15) % 360;
            const bin = Math.min(23, Math.floor(shifted / 15));
            const vibrancy = (0.35 + s * 1.4) * (1 - Math.abs(l - 0.5) * 0.6) * alphaW;
            hueWeights[bin] += vibrancy;
            hueSumH[bin] += shifted * vibrancy;
            hueSumS[bin] += s * vibrancy;
            hueSumL[bin] += l * vibrancy;
          } else {
            neutralWeight += alphaW;
            neutralLightSum += l * alphaW;
          }
        }

        let bestBin = -1;
        let bestWeight = 0;
        for (let bin = 0; bin < 24; bin++) {
          if (hueWeights[bin] > bestWeight) {
            bestWeight = hueWeights[bin];
            bestBin = bin;
          }
        }

        if (bestBin >= 0 && bestWeight > 0.25) {
          resolve({
            bucket: 0,
            hue: hueSumH[bestBin] / bestWeight,
            sat: hueSumS[bestBin] / bestWeight,
            light: hueSumL[bestBin] / bestWeight,
          });
          return;
        }

        const avgLight = neutralWeight > 0 ? neutralLightSum / neutralWeight : 0.2;
        resolve({
          bucket: 1,
          hue: 0,
          sat: 0,
          light: avgLight,
        });
      } catch {
        resolve(fallback);
      }
    };
    img.onerror = () => resolve(fallback);
    img.src = app.iconDataUrl!;
  });
}

export async function warmAppColorSignatures(
  apps: AppItem[]
): Promise<Record<string, AppColorSignature>> {
  const entries = await Promise.all(
    apps.map(async (app) => {
      const cacheKey = getIconCacheKey(app);
      let sig = colorCache.get(cacheKey);
      if (!sig) {
        sig = await sampleImageColorSignature(app);
        colorCache.set(cacheKey, sig);
      }
      return [getAppSortKey(app), sig] as const;
    })
  );
  return Object.fromEntries(entries);
}

export function sortInstalledApps(params: {
  apps: AppItem[];
  homeCount: number;
  sortMode: AppDrawerSortMode;
  appLastUsedAt: Record<string, number>;
  colorSignatures?: Record<string, AppColorSignature>;
}): AppItem[] {
  const { apps, homeCount, sortMode, appLastUsedAt, colorSignatures } = params;
  if (sortMode === 'default' || apps.length <= homeCount) {
    return apps;
  }

  const safeHome = Math.max(0, Math.min(homeCount, apps.length));
  const homeApps = apps.slice(0, safeHome);
  const installedApps = apps.slice(safeHome);

  if (installedApps.length <= 1) {
    return apps;
  }

  const defaultRank = new Map<string, number>();
  installedApps.forEach((app, idx) => {
    defaultRank.set(getAppSortKey(app), idx);
  });

  const sortedInstalled = [...installedApps].sort((a, b) => {
    const keyA = getAppSortKey(a);
    const keyB = getAppSortKey(b);

    if (sortMode === 'az') {
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    }

    if (sortMode === 'za') {
      return b.name.localeCompare(a.name, undefined, { sensitivity: 'base' });
    }

    if (sortMode === 'recent') {
      const tsA = appLastUsedAt[keyA] ?? 0;
      const tsB = appLastUsedAt[keyB] ?? 0;
      if (tsA !== tsB) return tsB - tsA;
      return (defaultRank.get(keyA) ?? 0) - (defaultRank.get(keyB) ?? 0);
    }

    if (sortMode === 'color') {
      const sigA = colorSignatures?.[keyA] ?? getCachedAppColorSignature(a);
      const sigB = colorSignatures?.[keyB] ?? getCachedAppColorSignature(b);
      if (sigA.bucket !== sigB.bucket) {
        return sigA.bucket - sigB.bucket;
      }
      if (sigA.bucket === 0) {
        const bandA = Math.floor(sigA.hue / 18);
        const bandB = Math.floor(sigB.hue / 18);
        if (bandA !== bandB) return bandA - bandB;
        if (Math.abs(sigA.hue - sigB.hue) > 6) return sigA.hue - sigB.hue;
        if (Math.abs(sigB.light - sigA.light) > 0.08) return sigB.light - sigA.light;
      } else if (Math.abs(sigB.light - sigA.light) > 0.05) {
        return sigB.light - sigA.light;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    }

    return 0;
  });

  return [...homeApps, ...sortedInstalled];
}
