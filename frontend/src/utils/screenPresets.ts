export interface ScreenPreset { width: number; height: number; label: string }

export const SCREEN_PRESETS: Record<string, ScreenPreset> = {
  '800x600': { width: 800, height: 600, label: '800 × 600 (4:3)' },
  '1024x768': { width: 1024, height: 768, label: '1024 × 768 (4:3)' },
  '1280x720': { width: 1280, height: 720, label: '1280 × 720 (16:9)' },
  '1280x800': { width: 1280, height: 800, label: '1280 × 800 (16:10)' },
  '1366x768': { width: 1366, height: 768, label: '1366 × 768 (16:9)' },
  '1440x900': { width: 1440, height: 900, label: '1440 × 900 (16:10)' },
  '1600x900': { width: 1600, height: 900, label: '1600 × 900 (16:9)' },
  '1920x1080': { width: 1920, height: 1080, label: '1920 × 1080 (16:9)' },
  '2560x1440': { width: 2560, height: 1440, label: '2560 × 1440 (16:9)' },
}

export const DEFAULT_SCREEN_PRESET = '1280x800'

export function screenPresetName(value?: string | null, width?: number | null, height?: number | null): string {
  if (value && SCREEN_PRESETS[value]) return value
  if (width && height && SCREEN_PRESETS[`${width}x${height}`]) return `${width}x${height}`
  return DEFAULT_SCREEN_PRESET
}
