export type GraphicsQuality = 'low' | 'medium' | 'high' | 'auto';
export type ResolvedGraphicsQuality = 'low' | 'medium' | 'high';

const STORAGE_KEY = 'vanguard_gfx_quality';

export function loadGraphicsQuality(): GraphicsQuality {
  if (typeof window === 'undefined') return 'auto';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'low' || saved === 'medium' || saved === 'high' || saved === 'auto') {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'auto';
}

export function saveGraphicsQuality(quality: GraphicsQuality): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, quality);
  } catch {
    // Ignore quota errors
  }
}

export function cycleGraphicsQuality(current: GraphicsQuality): GraphicsQuality {
  if (current === 'auto') return 'high';
  if (current === 'high') return 'medium';
  if (current === 'medium') return 'low';
  return 'auto';
}

export function formatGraphicsQualityLabel(quality: GraphicsQuality): string {
  if (quality === 'auto') return 'Auto';
  if (quality === 'high') return 'High';
  if (quality === 'medium') return 'Medium';
  return 'Low';
}
