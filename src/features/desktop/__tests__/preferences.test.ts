import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  APPEARANCE_MODES,
  GRADIENT_WALLPAPER_PRESET_IDS,
  PREFERENCES_SCHEMA_VERSION,
  PREFERENCES_STORAGE_KEY,
  SOLID_WALLPAPER_PRESET_IDS,
  WALLPAPER_MODES,
  type DesktopPreferences,
} from '../preferences/types.ts'
import {
  BUILTIN_WALLPAPER_PRESETS,
  createDefaultPreferences,
  isAppearanceMode,
  isGradientWallpaperPresetId,
  isSolidWallpaperPresetId,
  isValidWallpaperAssetId,
  isWallpaperMode,
  parsePersistedPreferences,
  resetAllPreferences,
  resetWallpaperInPreferences,
  serializePreferences,
  setAppearanceModeInPreferences,
  setDefaultWallpaperInPreferences,
  setGradientWallpaperInPreferences,
  setImageWallpaperInPreferences,
  setSolidWallpaperInPreferences,
  validateAndNormalizePreferences,
} from '../preferences/preferencesModel.ts'

describe('Preferences Domain Contracts & Defaults', () => {
  it('provides expected schema constants, modes, presets, and safe defaults', () => {
    assert.equal(PREFERENCES_STORAGE_KEY, 'noesis.preferences.v1')
    assert.equal(PREFERENCES_SCHEMA_VERSION, 1)
    assert.deepEqual(APPEARANCE_MODES, ['system', 'light', 'dark', 'oled'])
    assert.deepEqual(WALLPAPER_MODES, ['default', 'solid', 'gradient', 'image'])
    assert.equal(
      BUILTIN_WALLPAPER_PRESETS.length,
      SOLID_WALLPAPER_PRESET_IDS.length + GRADIENT_WALLPAPER_PRESET_IDS.length,
    )

    const defaults = createDefaultPreferences()
    assert.deepEqual(defaults, {
      appearance: { mode: 'system' },
      wallpaper: { mode: 'default' },
    })
  })

  it('validates mode enums, preset IDs, and asset IDs strictly', () => {
    assert.equal(isAppearanceMode('oled'), true)
    assert.equal(isAppearanceMode('high-contrast'), false)

    assert.equal(isWallpaperMode('gradient'), true)
    assert.equal(isWallpaperMode('video'), false)

    assert.equal(isSolidWallpaperPresetId('slate-mist'), true)
    assert.equal(isSolidWallpaperPresetId('horizon-mist'), false)
    assert.equal(isGradientWallpaperPresetId('horizon-mist'), true)
    assert.equal(isGradientWallpaperPresetId('slate-mist'), false)

    // Valid asset IDs
    assert.equal(isValidWallpaperAssetId('wp-2026-abc123'), true)
    assert.equal(isValidWallpaperAssetId('asset_01.v1'), true)

    // Rejected asset IDs (empty, URLs, data URIs, blob URLs, whitespace)
    assert.equal(isValidWallpaperAssetId(''), false)
    assert.equal(isValidWallpaperAssetId('   '), false)
    assert.equal(isValidWallpaperAssetId('blob:http://localhost:3000/1234'), false)
    assert.equal(isValidWallpaperAssetId('data:image/png;base64,AAAA'), false)
    assert.equal(isValidWallpaperAssetId('https://example.com/bg.jpg'), false)
    assert.equal(isValidWallpaperAssetId('../escape'), false)
    assert.equal(isValidWallpaperAssetId('a'.repeat(129)), false)
  })
})

describe('Preferences Validation, Serialization & Recovery', () => {
  it('treats null or empty storage input as a clean empty default', () => {
    const emptyNull = parsePersistedPreferences(null)
    assert.equal(emptyNull.status, 'empty')
    assert.deepEqual(emptyNull.issues, [])
    assert.equal(emptyNull.preserveRaw, false)
    assert.deepEqual(emptyNull.preferences, createDefaultPreferences())

    const emptyStr = parsePersistedPreferences('   ')
    assert.equal(emptyStr.status, 'empty')
    assert.deepEqual(emptyStr.issues, [])
  })

  it('round-trips valid preference documents across all wallpaper modes', () => {
    const samples: DesktopPreferences[] = [
      { appearance: { mode: 'system' }, wallpaper: { mode: 'default' } },
      { appearance: { mode: 'light' }, wallpaper: { mode: 'solid', presetId: 'slate-mist' } },
      { appearance: { mode: 'dark' }, wallpaper: { mode: 'gradient', presetId: 'indigo-night' } },
      { appearance: { mode: 'oled' }, wallpaper: { mode: 'image', assetId: 'wp-local-001' } },
    ]

    for (const sample of samples) {
      const json = serializePreferences(sample)
      const parsed = parsePersistedPreferences(json)
      assert.equal(parsed.status, 'valid')
      assert.deepEqual(parsed.issues, [])
      assert.equal(parsed.preserveRaw, false)
      assert.deepEqual(parsed.preferences, sample)
    }
  })

  it('handles corrupt JSON and non-object documents safely', () => {
    const corrupt = parsePersistedPreferences('{invalid-json')
    assert.equal(corrupt.status, 'invalid')
    assert.deepEqual(corrupt.issues, ['invalid-json'])
    assert.equal(corrupt.preserveRaw, false)
    assert.deepEqual(corrupt.preferences, createDefaultPreferences())

    const arrayDoc = validateAndNormalizePreferences([])
    assert.equal(arrayDoc.status, 'invalid')
    assert.deepEqual(arrayDoc.issues, ['invalid-document'])
    assert.equal(arrayDoc.preserveRaw, false)
  })

  it('preserves raw flag on unsupported future schema versions', () => {
    const future = parsePersistedPreferences(
      JSON.stringify({
        version: 2,
        appearance: { mode: 'dark' },
        wallpaper: { mode: 'default' },
      }),
    )
    assert.equal(future.status, 'unsupported-version')
    assert.deepEqual(future.issues, ['unsupported-version'])
    assert.equal(future.preserveRaw, true)
    assert.deepEqual(future.preferences, createDefaultPreferences())
  })

  it('normalizes invalid fields individually while keeping valid sibling fields', () => {
    const badAppearance = validateAndNormalizePreferences({
      version: 1,
      appearance: { mode: 'neon' },
      wallpaper: { mode: 'solid', presetId: 'deep-slate' },
    })
    assert.equal(badAppearance.status, 'normalized')
    assert.deepEqual(badAppearance.issues, ['invalid-appearance-mode'])
    assert.deepEqual(badAppearance.preferences, {
      appearance: { mode: 'system' },
      wallpaper: { mode: 'solid', presetId: 'deep-slate' },
    })

    const badPreset = validateAndNormalizePreferences({
      version: 1,
      appearance: { mode: 'oled' },
      wallpaper: { mode: 'solid', presetId: 'indigo-night' }, // gradient ID used in solid mode
    })
    assert.equal(badPreset.status, 'normalized')
    assert.deepEqual(badPreset.issues, ['unknown-wallpaper-preset'])
    assert.deepEqual(badPreset.preferences, {
      appearance: { mode: 'oled' },
      wallpaper: { mode: 'default' },
    })

    const missingAssetId = validateAndNormalizePreferences({
      version: 1,
      appearance: { mode: 'dark' },
      wallpaper: { mode: 'image' },
    })
    assert.equal(missingAssetId.status, 'normalized')
    assert.deepEqual(missingAssetId.issues, ['invalid-wallpaper-asset-id'])
    assert.deepEqual(missingAssetId.preferences, {
      appearance: { mode: 'dark' },
      wallpaper: { mode: 'default' },
    })

    const blobAssetId = validateAndNormalizePreferences({
      version: 1,
      appearance: { mode: 'dark' },
      wallpaper: { mode: 'image', assetId: 'blob:http://localhost:3000/abc' },
    })
    assert.equal(blobAssetId.status, 'normalized')
    assert.deepEqual(blobAssetId.issues, ['invalid-wallpaper-asset-id'])
    assert.equal(blobAssetId.preferences.wallpaper.mode, 'default')
  })
})

describe('Preferences State Transitions', () => {
  it('transitions cleanly across appearance modes and wallpaper modes without mutating input', () => {
    const initial = createDefaultPreferences()

    const dark = setAppearanceModeInPreferences(initial, 'dark')
    assert.equal(dark.appearance.mode, 'dark')
    assert.equal(initial.appearance.mode, 'system')
    assert.equal(setAppearanceModeInPreferences(dark, 'dark'), dark)

    const solid = setSolidWallpaperInPreferences(dark, 'midnight-ink')
    assert.deepEqual(solid.wallpaper, { mode: 'solid', presetId: 'midnight-ink' })
    assert.equal(solid.appearance.mode, 'dark')

    const gradient = setGradientWallpaperInPreferences(solid, 'nordic-dusk')
    assert.deepEqual(gradient.wallpaper, { mode: 'gradient', presetId: 'nordic-dusk' })

    const image = setImageWallpaperInPreferences(gradient, 'wp-asset-42')
    assert.deepEqual(image.wallpaper, { mode: 'image', assetId: 'wp-asset-42' })

    // Invalid assetId is safely ignored without corrupting current state
    assert.equal(setImageWallpaperInPreferences(image, 'blob:https://bad'), image)

    const resetWp = resetWallpaperInPreferences(image)
    assert.deepEqual(resetWp.wallpaper, { mode: 'default' })
    assert.equal(resetWp.appearance.mode, 'dark')
    assert.equal(setDefaultWallpaperInPreferences(resetWp), resetWp)

    const resetAll = resetAllPreferences()
    assert.deepEqual(resetAll, createDefaultPreferences())
  })
})
