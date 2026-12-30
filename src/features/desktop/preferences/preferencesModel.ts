import {
  APPEARANCE_MODES,
  GRADIENT_WALLPAPER_PRESET_IDS,
  PREFERENCES_SCHEMA_VERSION,
  SOLID_WALLPAPER_PRESET_IDS,
  WALLPAPER_MODES,
  type AppearanceMode,
  type DesktopPreferences,
  type GradientWallpaperPresetId,
  type PersistedDesktopPreferencesV1,
  type PreferenceParseResult,
  type PreferenceValidationIssueCode,
  type SolidWallpaperPresetId,
  type WallpaperAssetId,
  type WallpaperConfig,
  type WallpaperMode,
  type WallpaperPresetDefinition,
} from './types.ts'

const APPEARANCE_MODE_SET: ReadonlySet<string> = new Set(APPEARANCE_MODES)
const WALLPAPER_MODE_SET: ReadonlySet<string> = new Set(WALLPAPER_MODES)
const SOLID_PRESET_SET: ReadonlySet<string> = new Set(SOLID_WALLPAPER_PRESET_IDS)
const GRADIENT_PRESET_SET: ReadonlySet<string> = new Set(GRADIENT_WALLPAPER_PRESET_IDS)

/**
 * Asset IDs must be compact, printable identifiers (alphanumeric, '.', '_', '-'),
 * explicitly excluding blob:/data:/http:/https: URLs, whitespace, control chars,
 * and path-traversal sequences ('..').
 */
const ASSET_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/

export const BUILTIN_WALLPAPER_PRESETS: readonly WallpaperPresetDefinition[] = [
  { mode: 'solid', id: 'slate-mist', label: 'Slate Mist' },
  { mode: 'solid', id: 'warm-stone', label: 'Warm Stone' },
  { mode: 'solid', id: 'deep-slate', label: 'Deep Slate' },
  { mode: 'solid', id: 'midnight-ink', label: 'Midnight Ink' },
  { mode: 'gradient', id: 'horizon-mist', label: 'Horizon Mist' },
  { mode: 'gradient', id: 'nordic-dusk', label: 'Nordic Dusk' },
  { mode: 'gradient', id: 'indigo-night', label: 'Indigo Night' },
  { mode: 'gradient', id: 'graphite-glow', label: 'Graphite Glow' },
] as const

/**
 * Preserves compile-time exhaustiveness checking on discriminated unions
 * while returning a safe default instead of throwing on malformed runtime input.
 */
function exhaustiveWallpaperFallback(_value: never): WallpaperConfig {
  return { mode: 'default' }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isAppearanceMode(value: unknown): value is AppearanceMode {
  return typeof value === 'string' && APPEARANCE_MODE_SET.has(value)
}

export function isWallpaperMode(value: unknown): value is WallpaperMode {
  return typeof value === 'string' && WALLPAPER_MODE_SET.has(value)
}

export function isSolidWallpaperPresetId(value: unknown): value is SolidWallpaperPresetId {
  return typeof value === 'string' && SOLID_PRESET_SET.has(value)
}

export function isGradientWallpaperPresetId(value: unknown): value is GradientWallpaperPresetId {
  return typeof value === 'string' && GRADIENT_PRESET_SET.has(value)
}

export function isValidWallpaperAssetId(value: unknown): value is WallpaperAssetId {
  return typeof value === 'string' && ASSET_ID_PATTERN.test(value) && !value.includes('..')
}

export function createDefaultPreferences(): DesktopPreferences {
  return {
    appearance: { mode: 'system' },
    wallpaper: { mode: 'default' },
  }
}

function isValidWallpaperConfig(value: unknown): value is WallpaperConfig {
  if (!isRecord(value) || !isWallpaperMode(value.mode)) {
    return false
  }
  switch (value.mode) {
    case 'default':
      return true
    case 'solid':
      return isSolidWallpaperPresetId(value.presetId)
    case 'gradient':
      return isGradientWallpaperPresetId(value.presetId)
    case 'image':
      return isValidWallpaperAssetId(value.assetId)
    default:
      exhaustiveWallpaperFallback(value.mode)
      return false
  }
}

function sanitizeAppearanceMode(preferences: unknown): {
  mode: AppearanceMode
  valid: boolean
} {
  if (
    isRecord(preferences) &&
    isRecord(preferences.appearance) &&
    isAppearanceMode(preferences.appearance.mode)
  ) {
    return { mode: preferences.appearance.mode, valid: true }
  }
  return { mode: 'system', valid: false }
}

function sanitizeWallpaperConfig(preferences: unknown): {
  wallpaper: WallpaperConfig
  valid: boolean
} {
  if (isRecord(preferences) && isRecord(preferences.wallpaper)) {
    const issues: PreferenceValidationIssueCode[] = []
    const wallpaper = normalizeWallpaper(preferences.wallpaper, issues)
    return { wallpaper, valid: issues.length === 0 }
  }
  return { wallpaper: { mode: 'default' }, valid: false }
}

/**
 * Converts domain preferences into a clean, versioned V1 document.
 * Defensively sanitizes fields so invalid runtime values can never be serialized.
 */
export function toPersistedPreferencesV1(
  preferences: DesktopPreferences,
): PersistedDesktopPreferencesV1 {
  const { mode } = sanitizeAppearanceMode(preferences)
  const { wallpaper } = sanitizeWallpaperConfig(preferences)

  return {
    version: PREFERENCES_SCHEMA_VERSION,
    appearance: { mode },
    wallpaper,
  }
}

export function serializePreferences(preferences: DesktopPreferences): string {
  return JSON.stringify(toPersistedPreferencesV1(preferences))
}

function normalizeWallpaper(
  rawWallpaper: unknown,
  issues: PreferenceValidationIssueCode[],
): WallpaperConfig {
  if (!isRecord(rawWallpaper)) {
    issues.push('invalid-wallpaper-mode')
    return { mode: 'default' }
  }

  const rawMode = rawWallpaper.mode
  if (!isWallpaperMode(rawMode)) {
    issues.push('invalid-wallpaper-mode')
    return { mode: 'default' }
  }

  switch (rawMode) {
    case 'default':
      return { mode: 'default' }
    case 'solid':
      if (isSolidWallpaperPresetId(rawWallpaper.presetId)) {
        return { mode: 'solid', presetId: rawWallpaper.presetId }
      }
      issues.push('unknown-wallpaper-preset')
      return { mode: 'default' }
    case 'gradient':
      if (isGradientWallpaperPresetId(rawWallpaper.presetId)) {
        return { mode: 'gradient', presetId: rawWallpaper.presetId }
      }
      issues.push('unknown-wallpaper-preset')
      return { mode: 'default' }
    case 'image':
      if (isValidWallpaperAssetId(rawWallpaper.assetId)) {
        return { mode: 'image', assetId: rawWallpaper.assetId }
      }
      issues.push('invalid-wallpaper-asset-id')
      return { mode: 'default' }
    default:
      return exhaustiveWallpaperFallback(rawMode)
  }
}

/**
 * Validates and normalizes an untrusted parsed preference document.
 * - Rejects non-object documents and unsupported schema versions safely.
 * - Sets preserveRaw=true for unsupported positive integer versions so newer
 *   schemas are not silently overwritten on startup.
 * - Normalizes individual invalid fields to safe defaults while preserving
 *   valid sibling fields and stripping any unexpected properties.
 */
export function validateAndNormalizePreferences(raw: unknown): PreferenceParseResult {
  if (!isRecord(raw)) {
    return {
      status: 'invalid',
      preferences: createDefaultPreferences(),
      issues: ['invalid-document'],
      preserveRaw: false,
    }
  }

  if (raw.version !== PREFERENCES_SCHEMA_VERSION) {
    const isUnsupportedVersion =
      typeof raw.version === 'number' && Number.isInteger(raw.version) && raw.version > 0
    return {
      status: isUnsupportedVersion ? 'unsupported-version' : 'invalid',
      preferences: createDefaultPreferences(),
      issues: [isUnsupportedVersion ? 'unsupported-version' : 'invalid-document'],
      preserveRaw: isUnsupportedVersion,
    }
  }

  const issues: PreferenceValidationIssueCode[] = []

  let mode: AppearanceMode = 'system'
  if (isRecord(raw.appearance) && isAppearanceMode(raw.appearance.mode)) {
    mode = raw.appearance.mode
  } else {
    issues.push('invalid-appearance-mode')
  }

  const wallpaper = normalizeWallpaper(raw.wallpaper, issues)

  return {
    status: issues.length === 0 ? 'valid' : 'normalized',
    preferences: {
      appearance: { mode },
      wallpaper,
    },
    issues,
    preserveRaw: false,
  }
}

export function parsePersistedPreferences(raw: string | null): PreferenceParseResult {
  if (raw === null || raw.trim() === '') {
    return {
      status: 'empty',
      preferences: createDefaultPreferences(),
      issues: [],
      preserveRaw: false,
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {
      status: 'invalid',
      preferences: createDefaultPreferences(),
      issues: ['invalid-json'],
      preserveRaw: false,
    }
  }

  return validateAndNormalizePreferences(parsed)
}

export function setAppearanceModeInPreferences(
  preferences: DesktopPreferences,
  mode: AppearanceMode,
): DesktopPreferences {
  const currentAppearance = sanitizeAppearanceMode(preferences)
  const currentWallpaper = sanitizeWallpaperConfig(preferences)
  const isStateClean = currentAppearance.valid && currentWallpaper.valid

  if (!isAppearanceMode(mode)) {
    return isStateClean
      ? preferences
      : { appearance: { mode: currentAppearance.mode }, wallpaper: currentWallpaper.wallpaper }
  }

  if (isStateClean && currentAppearance.mode === mode) {
    return preferences
  }

  return {
    appearance: { mode },
    wallpaper: currentWallpaper.wallpaper,
  }
}

export function setDefaultWallpaperInPreferences(
  preferences: DesktopPreferences,
): DesktopPreferences {
  const currentAppearance = sanitizeAppearanceMode(preferences)
  const currentWallpaperValid =
    isRecord(preferences) && isValidWallpaperConfig(preferences.wallpaper)

  if (
    currentAppearance.valid &&
    currentWallpaperValid &&
    preferences.wallpaper.mode === 'default'
  ) {
    return preferences
  }

  return {
    appearance: { mode: currentAppearance.mode },
    wallpaper: { mode: 'default' },
  }
}

export function setSolidWallpaperInPreferences(
  preferences: DesktopPreferences,
  presetId: SolidWallpaperPresetId,
): DesktopPreferences {
  const currentAppearance = sanitizeAppearanceMode(preferences)
  const currentWallpaper = sanitizeWallpaperConfig(preferences)
  const isStateClean = currentAppearance.valid && currentWallpaper.valid

  if (!isSolidWallpaperPresetId(presetId)) {
    return isStateClean
      ? preferences
      : { appearance: { mode: currentAppearance.mode }, wallpaper: currentWallpaper.wallpaper }
  }

  if (
    isStateClean &&
    currentWallpaper.wallpaper.mode === 'solid' &&
    currentWallpaper.wallpaper.presetId === presetId
  ) {
    return preferences
  }

  return {
    appearance: { mode: currentAppearance.mode },
    wallpaper: { mode: 'solid', presetId },
  }
}

export function setGradientWallpaperInPreferences(
  preferences: DesktopPreferences,
  presetId: GradientWallpaperPresetId,
): DesktopPreferences {
  const currentAppearance = sanitizeAppearanceMode(preferences)
  const currentWallpaper = sanitizeWallpaperConfig(preferences)
  const isStateClean = currentAppearance.valid && currentWallpaper.valid

  if (!isGradientWallpaperPresetId(presetId)) {
    return isStateClean
      ? preferences
      : { appearance: { mode: currentAppearance.mode }, wallpaper: currentWallpaper.wallpaper }
  }

  if (
    isStateClean &&
    currentWallpaper.wallpaper.mode === 'gradient' &&
    currentWallpaper.wallpaper.presetId === presetId
  ) {
    return preferences
  }

  return {
    appearance: { mode: currentAppearance.mode },
    wallpaper: { mode: 'gradient', presetId },
  }
}

export function setImageWallpaperInPreferences(
  preferences: DesktopPreferences,
  assetId: WallpaperAssetId,
): DesktopPreferences {
  const currentAppearance = sanitizeAppearanceMode(preferences)
  const currentWallpaper = sanitizeWallpaperConfig(preferences)
  const isStateClean = currentAppearance.valid && currentWallpaper.valid

  if (!isValidWallpaperAssetId(assetId)) {
    return isStateClean
      ? preferences
      : { appearance: { mode: currentAppearance.mode }, wallpaper: currentWallpaper.wallpaper }
  }

  if (
    isStateClean &&
    currentWallpaper.wallpaper.mode === 'image' &&
    currentWallpaper.wallpaper.assetId === assetId
  ) {
    return preferences
  }

  return {
    appearance: { mode: currentAppearance.mode },
    wallpaper: { mode: 'image', assetId },
  }
}

export function resetWallpaperInPreferences(preferences: DesktopPreferences): DesktopPreferences {
  return setDefaultWallpaperInPreferences(preferences)
}

export function resetAllPreferences(): DesktopPreferences {
  return createDefaultPreferences()
}
