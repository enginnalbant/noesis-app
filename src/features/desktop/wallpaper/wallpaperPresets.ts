/*
 * NOESIS Desktop — Built-in Wallpaper Preset Catalog & Resolver (Stage 04, Step 04)
 * Reuses the accepted Step 02 preset identifiers without duplicating or renaming them.
 * Presentation values live in CSS (@layer blocks) keyed by data-wallpaper-preset.
 */

import {
  GRADIENT_WALLPAPER_PRESET_IDS,
  SOLID_WALLPAPER_PRESET_IDS,
  type GradientWallpaperPresetId,
  type ResolvedWallpaperView,
  type SolidWallpaperPresetId,
  type WallpaperConfig,
  type WallpaperPresetDefinition,
  type WallpaperPresetId,
} from '../preferences/types.ts'
import {
  BUILTIN_WALLPAPER_PRESETS,
  isGradientWallpaperPresetId,
  isSolidWallpaperPresetId,
  isWallpaperMode,
} from '../preferences/preferencesModel.ts'

export type WallpaperFallbackReason =
  'none' | 'invalid-config' | 'unknown-preset' | 'image-deferred'

export interface WallpaperRenderState {
  readonly mode: 'default' | 'solid' | 'gradient'
  readonly presetId: WallpaperPresetId | null
  readonly fallbackReason: WallpaperFallbackReason
}

export interface SolidWallpaperPresetSpec {
  readonly mode: 'solid'
  readonly id: SolidWallpaperPresetId
  readonly label: string
}

export interface GradientWallpaperPresetSpec {
  readonly mode: 'gradient'
  readonly id: GradientWallpaperPresetId
  readonly label: string
}

function buildSolidCatalog(): Readonly<Record<SolidWallpaperPresetId, SolidWallpaperPresetSpec>> {
  const entries: Partial<Record<SolidWallpaperPresetId, SolidWallpaperPresetSpec>> = {}
  for (const preset of BUILTIN_WALLPAPER_PRESETS) {
    if (preset.mode === 'solid') {
      entries[preset.id] = { mode: 'solid', id: preset.id, label: preset.label }
    }
  }
  return Object.freeze(entries as Record<SolidWallpaperPresetId, SolidWallpaperPresetSpec>)
}

function buildGradientCatalog(): Readonly<
  Record<GradientWallpaperPresetId, GradientWallpaperPresetSpec>
> {
  const entries: Partial<Record<GradientWallpaperPresetId, GradientWallpaperPresetSpec>> = {}
  for (const preset of BUILTIN_WALLPAPER_PRESETS) {
    if (preset.mode === 'gradient') {
      entries[preset.id] = { mode: 'gradient', id: preset.id, label: preset.label }
    }
  }
  return Object.freeze(entries as Record<GradientWallpaperPresetId, GradientWallpaperPresetSpec>)
}

export const SOLID_WALLPAPER_CATALOG = buildSolidCatalog()
export const GRADIENT_WALLPAPER_CATALOG = buildGradientCatalog()

export const ALL_WALLPAPER_PRESETS: readonly WallpaperPresetDefinition[] = Object.freeze([
  ...SOLID_WALLPAPER_PRESET_IDS.map((id) => SOLID_WALLPAPER_CATALOG[id]),
  ...GRADIENT_WALLPAPER_PRESET_IDS.map((id) => GRADIENT_WALLPAPER_CATALOG[id]),
])

export function getWallpaperPresetById(id: string): WallpaperPresetDefinition | undefined {
  if (isSolidWallpaperPresetId(id)) {
    return SOLID_WALLPAPER_CATALOG[id]
  }
  if (isGradientWallpaperPresetId(id)) {
    return GRADIENT_WALLPAPER_CATALOG[id]
  }
  return undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Resolves a Step 02 WallpaperConfig (or untrusted runtime input) into a safe
 * Step 04 rendering state. Unknown presets, malformed objects, and deferred
 * image configs fall back deterministically to the unchanged default background.
 */
export function resolveWallpaperRenderState(
  config: WallpaperConfig | ResolvedWallpaperView | null | undefined,
): WallpaperRenderState {
  if (config === undefined) {
    return { mode: 'default', presetId: null, fallbackReason: 'none' }
  }

  if (!isRecord(config) || !isWallpaperMode(config.mode)) {
    return { mode: 'default', presetId: null, fallbackReason: 'invalid-config' }
  }

  switch (config.mode) {
    case 'default':
      return { mode: 'default', presetId: null, fallbackReason: 'none' }
    case 'solid':
      if (isSolidWallpaperPresetId(config.presetId)) {
        return { mode: 'solid', presetId: config.presetId, fallbackReason: 'none' }
      }
      return { mode: 'default', presetId: null, fallbackReason: 'unknown-preset' }
    case 'gradient':
      if (isGradientWallpaperPresetId(config.presetId)) {
        return { mode: 'gradient', presetId: config.presetId, fallbackReason: 'none' }
      }
      return { mode: 'default', presetId: null, fallbackReason: 'unknown-preset' }
    case 'image':
      // Local image rendering is deferred to Step 05; fall back safely without error.
      return { mode: 'default', presetId: null, fallbackReason: 'image-deferred' }
  }
}
