import { AnimationQuality } from '../types/launcher';

export type DeviceCapabilityTier = 'constrained' | 'balanced' | 'high';

export interface ScaledRuntimeProfile {
  tier: DeviceCapabilityTier;
  fullResLruLimit: number;
  preloadNextDelayMs: number;
  allowImagePreDecode: boolean;
  maxConcurrentEquirectCrops: number;
  searchProbeConcurrency: number;
  catalogRefreshDelayMs: number;
}

interface NavigatorWithDeviceMemory extends Navigator {
  deviceMemory?: number;
}

/**
 * Computes an adaptive hardware profile from device RAM hints, screen pixel
 * density, and the user's chosen animation quality tier.
 */
export function resolveScaledRuntimeProfile(
  animationQuality: AnimationQuality,
  isNativeAndroid: boolean
): ScaledRuntimeProfile {
  let deviceMemoryGb: number | null = null;
  let cpuCores = 4;
  let viewportPixels = 1920 * 1080;

  if (typeof navigator !== 'undefined') {
    const nav = navigator as NavigatorWithDeviceMemory;
    if (typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)) {
      deviceMemoryGb = nav.deviceMemory;
    }
    if (typeof nav.hardwareConcurrency === 'number' && Number.isFinite(nav.hardwareConcurrency)) {
      cpuCores = nav.hardwareConcurrency;
    }
  }

  if (typeof window !== 'undefined') {
    const w = Math.max(window.innerWidth || 1280, window.screen?.width || 1280);
    const h = Math.max(window.innerHeight || 720, window.screen?.height || 720);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    viewportPixels = w * h * dpr * dpr;
  }

  let baseTier: DeviceCapabilityTier = 'balanced';
  if (
    (deviceMemoryGb !== null && deviceMemoryGb <= 2) ||
    cpuCores <= 2 ||
    (isNativeAndroid && viewportPixels <= 1280 * 720 * 1.2)
  ) {
    baseTier = 'constrained';
  } else if (
    (deviceMemoryGb !== null && deviceMemoryGb >= 6 && cpuCores >= 6) ||
    (!isNativeAndroid && deviceMemoryGb === null && cpuCores >= 8)
  ) {
    baseTier = 'high';
  }

  // Respect explicit animation quality preferences as an upper/lower hint
  let tier: DeviceCapabilityTier = baseTier;
  if (animationQuality === 'basic') {
    tier = 'constrained';
  } else if (animationQuality === 'smooth' && tier === 'high') {
    tier = 'balanced';
  } else if (animationQuality === 'fluid' && baseTier !== 'constrained') {
    tier = 'high';
  }

  if (tier === 'constrained') {
    return {
      tier,
      fullResLruLimit: 2,
      preloadNextDelayMs: 650,
      allowImagePreDecode: animationQuality !== 'basic',
      maxConcurrentEquirectCrops: 1,
      searchProbeConcurrency: 3,
      catalogRefreshDelayMs: 850,
    };
  }

  if (tier === 'high') {
    return {
      tier,
      fullResLruLimit: 8,
      preloadNextDelayMs: 180,
      allowImagePreDecode: true,
      maxConcurrentEquirectCrops: 3,
      searchProbeConcurrency: 6,
      catalogRefreshDelayMs: 450,
    };
  }

  return {
    tier: 'balanced',
    fullResLruLimit: 4,
    preloadNextDelayMs: 280,
    allowImagePreDecode: true,
    maxConcurrentEquirectCrops: 2,
    searchProbeConcurrency: 4,
    catalogRefreshDelayMs: 650,
  };
}
