/*
 * NOESIS Desktop — Personalization Domain Types & Contracts (Stage 04, Step 02)
 * Pure TypeScript contracts independent of Vue components, DOM APIs, and storage engines.
 */

export const PREFERENCES_STORAGE_KEY = 'noesis.preferences.v1'
export const PREFERENCES_SCHEMA_VERSION = 1 as const

export const WALLPAPER_ASSETS_DB_NAME = 'noesis-desktop-assets'
export const WALLPAPER_ASSETS_STORE_NAME = 'wallpapers'

export const APPEARANCE_MODES = ['system', 'light', 'dark', 'oled'] as const
export type AppearanceMode = (typeof APPEARANCE_MODES)[number]

/**
 * Runtime-derived theme state (never persisted in preference metadata).
 */
export type ResolvedAppearance = 'light' | 'dark' | 'oled'

export const WALLPAPER_MODES = ['default', 'solid', 'gradient', 'image'] as const
export type WallpaperMode = (typeof WALLPAPER_MODES)[number]

export const SOLID_WALLPAPER_PRESET_IDS = [
  'slate-mist',
  'warm-stone',
  'deep-slate',
  'midnight-ink',
] as const
export type SolidWallpaperPresetId = (typeof SOLID_WALLPAPER_PRESET_IDS)[number]

export const GRADIENT_WALLPAPER_PRESET_IDS = [
  'horizon-mist',
  'nordic-dusk',
  'indigo-night',
  'graphite-glow',
] as const
export type GradientWallpaperPresetId = (typeof GRADIENT_WALLPAPER_PRESET_IDS)[number]

export type WallpaperPresetId = SolidWallpaperPresetId | GradientWallpaperPresetId

export type WallpaperPresetDefinition =
  | {
      readonly mode: 'solid'
      readonly id: SolidWallpaperPresetId
      readonly label: string
    }
  | {
      readonly mode: 'gradient'
      readonly id: GradientWallpaperPresetId
      readonly label: string
    }

/**
 * Stable identifier referencing a local binary wallpaper asset stored outside
 * preference metadata (never a blob: URL, data: URL, or remote URL).
 */
export type WallpaperAssetId = string

export interface AppearancePreferences {
  readonly mode: AppearanceMode
}

export type DefaultWallpaperConfig = {
  readonly mode: 'default'
}

export type SolidWallpaperConfig = {
  readonly mode: 'solid'
  readonly presetId: SolidWallpaperPresetId
}

export type GradientWallpaperConfig = {
  readonly mode: 'gradient'
  readonly presetId: GradientWallpaperPresetId
}

export type ImageWallpaperConfig = {
  readonly mode: 'image'
  readonly assetId: WallpaperAssetId
}

/**
 * Discriminated union preventing ambiguous wallpaper states
 * (such as mode: 'image' without an assetId or preset modes with mismatched IDs).
 */
export type WallpaperConfig =
  DefaultWallpaperConfig | SolidWallpaperConfig | GradientWallpaperConfig | ImageWallpaperConfig

export interface DesktopPreferences {
  readonly appearance: AppearancePreferences
  readonly wallpaper: WallpaperConfig
}

export interface PersistedDesktopPreferencesV1 {
  readonly version: typeof PREFERENCES_SCHEMA_VERSION
  readonly appearance: AppearancePreferences
  readonly wallpaper: WallpaperConfig
}

export type PreferenceValidationIssueCode =
  | 'invalid-json'
  | 'invalid-document'
  | 'unsupported-version'
  | 'invalid-appearance-mode'
  | 'invalid-wallpaper-mode'
  | 'unknown-wallpaper-preset'
  | 'invalid-wallpaper-asset-id'

export type PreferenceParseStatus =
  'empty' | 'valid' | 'normalized' | 'unsupported-version' | 'invalid'

export interface PreferenceParseResult {
  readonly status: PreferenceParseStatus
  readonly preferences: DesktopPreferences
  readonly issues: readonly PreferenceValidationIssueCode[]
  /**
   * True when an unsupported schema version is encountered so persistence layers
   * avoid silently overwriting a potentially newer document format.
   */
  readonly preserveRaw: boolean
}

/* ============================================================================
   Boundary Contracts for Subsequent Stage 04 Steps (Interfaces Only)
   ============================================================================ */

export const SUPPORTED_WALLPAPER_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type SupportedWallpaperMimeType = (typeof SUPPORTED_WALLPAPER_MIME_TYPES)[number]

export interface WallpaperAssetMetadata {
  readonly id: WallpaperAssetId
  readonly mimeType: SupportedWallpaperMimeType
  readonly byteSize: number
  readonly width: number
  readonly height: number
  readonly createdAt: number
}

export interface WallpaperAssetRecord {
  readonly metadata: WallpaperAssetMetadata
  readonly blob: Blob
}

export type WallpaperAssetErrorCode =
  | 'unsupported-format'
  | 'empty-file'
  | 'file-too-large'
  | 'dimensions-too-large'
  | 'decode-failed'
  | 'storage-unavailable'
  | 'quota-exceeded'
  | 'read-failed'
  | 'write-failed'
  | 'delete-failed'
  | 'not-found'
  | 'superseded'

export type WallpaperRuntimeStatus = 'idle' | 'loading' | 'ready' | 'fallback' | 'error'

/**
 * Runtime view contract consumed by the wallpaper rendering layer (Step 04/05).
 * Object URLs live strictly in memory and are never persisted.
 */
export type ResolvedWallpaperView =
  | { readonly mode: 'default' }
  | { readonly mode: 'solid'; readonly presetId: SolidWallpaperPresetId }
  | { readonly mode: 'gradient'; readonly presetId: GradientWallpaperPresetId }
  | { readonly mode: 'image'; readonly assetId: WallpaperAssetId; readonly objectUrl: string }

/**
 * Contract for the Step 03 Appearance Mode Controller.
 */
export interface AppearanceController {
  apply(mode: AppearanceMode): ResolvedAppearance
  getResolved(): ResolvedAppearance
  subscribe(listener: (resolved: ResolvedAppearance) => void): () => void
  dispose(): void
}

/**
 * Contract for the Step 05 async binary wallpaper asset repository (e.g., IndexedDB).
 */
export interface WallpaperAssetRepository {
  isAvailable(): boolean
  get(assetId: WallpaperAssetId): Promise<WallpaperAssetRecord | null>
  put(record: WallpaperAssetRecord): Promise<void>
  delete(assetId: WallpaperAssetId): Promise<void>
}

/**
 * Contract for Step 08 preference metadata storage adapter.
 */
export interface PreferencesStorageAdapter {
  load(): PreferenceParseResult
  save(preferences: DesktopPreferences): boolean
}

/**
 * Public mutation contract for the reactive preferences store.
 */
export interface PreferencesStoreActions {
  setAppearanceMode(mode: AppearanceMode): void
  setDefaultWallpaper(): void
  setSolidWallpaper(presetId: SolidWallpaperPresetId): void
  setGradientWallpaper(presetId: GradientWallpaperPresetId): void
  setImageWallpaper(assetId: WallpaperAssetId): void
  resetWallpaper(): void
  resetAllPreferences(): void
}
