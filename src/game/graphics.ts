export type GraphicsQuality = 'low' | 'high';

const STORAGE_KEY = 'vanguard_gfx_quality';

export function loadGraphicsQuality(): GraphicsQuality {
  if (typeof window === 'undefined') return 'high';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'low' || saved === 'high') return saved;
  } catch {
    // Ignore storage access errors
  }
  return 'high';
}

export function saveGraphicsQuality(quality: GraphicsQuality): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, quality);
  } catch {
    // Ignore quota errors
  }
}
