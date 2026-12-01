export type QualityMode = 'auto' | 'high' | 'low';

export const QUALITY_STORAGE_KEY = 'mini-race-live:quality';

export const QUALITY_LABEL: Record<QualityMode, string> = {
  auto: 'AUTO',
  high: 'HIGH',
  low: 'LOW',
};

export interface QualityProfile {
  maxPixels: number;
  shadows: boolean;
  shadowMapSize: number;
  lobbyFps: number;
  raceFps: number;
}

export const QUALITY_PROFILES: Record<QualityMode, QualityProfile> = {
  // Balanced for integrated GPUs: render below native 1080p and upscale.
  auto: {
    maxPixels: 1_450_000,
    shadows: false,
    shadowMapSize: 1024,
    lobbyFps: 30,
    raceFps: 60,
  },
  high: {
    maxPixels: 2_300_000,
    shadows: true,
    shadowMapSize: 1536,
    lobbyFps: 60,
    raceFps: 60,
  },
  low: {
    maxPixels: 900_000,
    shadows: false,
    shadowMapSize: 768,
    lobbyFps: 30,
    raceFps: 60,
  },
};

export function readStoredQuality(): QualityMode {
  try {
    const value = localStorage.getItem(QUALITY_STORAGE_KEY);
    if (value === 'high' || value === 'low' || value === 'auto') return value;
  } catch {
    // localStorage can be blocked in private contexts.
  }
  return 'auto';
}

export function storeQuality(mode: QualityMode): void {
  try {
    localStorage.setItem(QUALITY_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}
