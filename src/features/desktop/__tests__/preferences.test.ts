import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  APPEARANCE_MODES,
  GRADIENT_WALLPAPER_PRESET_IDS,
  PREFERENCES_SCHEMA_VERSION,
  PREFERENCES_STORAGE_KEY,
  SOLID_WALLPAPER_PRESET_IDS,
  WALLPAPER_MODES,
  type AppearanceMode,
  type DesktopPreferences,
  type GradientWallpaperPresetId,
  type SolidWallpaperPresetId,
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
  toPersistedPreferencesV1,
  validateAndNormalizePreferences,
} from '../preferences/preferencesModel.ts'

describe('Preferences Domain Contracts & Defaults', () => {
  it('provides expected schema constants, modes, presets, and safe defaults', () => {
    assert.equal(PREFERENCES_STORAGE_KEY, 'noesis.preferences.v1')
    assert.equal(PREFERENCES_SCHEMA_VERSION, 1)
    assert.deepEqual(APPEARANCE_MODES, ['system', 'light', 'dark', 'oled'])
    assert.deepEqual(WALLPAPER_MODES, ['default', 'solid', 'gradient', 'image'])

    // Catalog stays strictly 1:1 with declared preset ID tuples with no duplicates
    const solidCatalogIds = BUILTIN_WALLPAPER_PRESETS.filter((p) => p.mode === 'solid').map(
      (p) => p.id,
    )
    const gradientCatalogIds = BUILTIN_WALLPAPER_PRESETS.filter((p) => p.mode === 'gradient').map(
      (p) => p.id,
    )
    assert.deepEqual(solidCatalogIds, [...SOLID_WALLPAPER_PRESET_IDS])
    assert.deepEqual(gradientCatalogIds, [...GRADIENT_WALLPAPER_PRESET_IDS])
    assert.equal(
      new Set(BUILTIN_WALLPAPER_PRESETS.map((p) => p.id)).size,
      BUILTIN_WALLPAPER_PRESETS.length,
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
    assert.equal(isAppearanceMode(123), false)
    assert.equal(isAppearanceMode(null), false)

    assert.equal(isWallpaperMode('gradient'), true)
    assert.equal(isWallpaperMode('video'), false)
    assert.equal(isWallpaperMode(undefined), false)

    assert.equal(isSolidWallpaperPresetId('slate-mist'), true)
    assert.equal(isSolidWallpaperPresetId('horizon-mist'), false)
    assert.equal(isSolidWallpaperPresetId(null), false)
    assert.equal(isGradientWallpaperPresetId('horizon-mist'), true)
    assert.equal(isGradientWallpaperPresetId('slate-mist'), false)
    assert.equal(isGradientWallpaperPresetId(42), false)

    // Valid asset IDs
    assert.equal(isValidWallpaperAssetId('wp-2026-abc123'), true)
    assert.equal(isValidWallpaperAssetId('asset_01.v1'), true)

    // Rejected asset IDs (empty, URLs, data URIs, blob URLs, traversal, whitespace, length)
    assert.equal(isValidWallpaperAssetId(''), false)
    assert.equal(isValidWallpaperAssetId('   '), false)
    assert.equal(isValidWallpaperAssetId('blob:http://localhost:3000/1234'), false)
    assert.equal(isValidWallpaperAssetId('data:image/png;base64,AAAA'), false)
    assert.equal(isValidWallpaperAssetId('https://example.com/bg.jpg'), false)
    assert.equal(isValidWallpaperAssetId('../escape'), false)
    assert.equal(isValidWallpaperAssetId('asset..escape'), false)
    assert.equal(isValidWallpaperAssetId('a'.repeat(129)), false)
    assert.equal(isValidWallpaperAssetId(999), false)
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

  it('deterministically serializes and round-trips valid preference documents across all modes', () => {
    const samples: DesktopPreferences[] = [
      { appearance: { mode: 'system' }, wallpaper: { mode: 'default' } },
      { appearance: { mode: 'light' }, wallpaper: { mode: 'solid', presetId: 'slate-mist' } },
      { appearance: { mode: 'dark' }, wallpaper: { mode: 'gradient', presetId: 'indigo-night' } },
      { appearance: { mode: 'oled' }, wallpaper: { mode: 'image', assetId: 'wp-local-001' } },
    ]

    for (const sample of samples) {
      const json1 = serializePreferences(sample)
      const json2 = serializePreferences(sample)
      assert.equal(json1, json2)

      const parsed = parsePersistedPreferences(json1)
      assert.equal(parsed.status, 'valid')
      assert.deepEqual(parsed.issues, [])
      assert.equal(parsed.preserveRaw, false)
      assert.deepEqual(parsed.preferences, sample)
      assert.equal(serializePreferences(parsed.preferences), json1)
    }
  })

  it('handles corrupt JSON, invalid primitives, and non-object documents safely', () => {
    const corrupt = parsePersistedPreferences('{invalid-json')
    assert.equal(corrupt.status, 'invalid')
    assert.deepEqual(corrupt.issues, ['invalid-json'])
    assert.equal(corrupt.preserveRaw, false)
    assert.deepEqual(corrupt.preferences, createDefaultPreferences())

    for (const badDoc of [null, undefined, true, 42, 'string', []]) {
      const res = validateAndNormalizePreferences(badDoc)
      assert.equal(res.status, 'invalid')
      assert.deepEqual(res.issues, ['invalid-document'])
      assert.equal(res.preserveRaw, false)
      assert.deepEqual(res.preferences, createDefaultPreferences())
    }
  })

  it('distinguishes unsupported future integer versions from invalid version values', () => {
    // Supported future positive integers -> unsupported-version + preserveRaw: true
    for (const futureVersion of [2, 3, 99]) {
      const future = parsePersistedPreferences(
        JSON.stringify({
          version: futureVersion,
          appearance: { mode: 'dark' },
          wallpaper: { mode: 'default' },
        }),
      )
      assert.equal(future.status, 'unsupported-version')
      assert.deepEqual(future.issues, ['unsupported-version'])
      assert.equal(future.preserveRaw, true)
      assert.deepEqual(future.preferences, createDefaultPreferences())
    }

    // Negative, zero, non-integer, string, NaN, missing version -> invalid + preserveRaw: false
    for (const invalidVersion of [-1, 0, 1.5, '1', null, undefined, Number.NaN, Infinity]) {
      const res = validateAndNormalizePreferences({
        version: invalidVersion,
        appearance: { mode: 'dark' },
        wallpaper: { mode: 'default' },
      })
      assert.equal(res.status, 'invalid')
      assert.deepEqual(res.issues, ['invalid-document'])
      assert.equal(res.preserveRaw, false)
      assert.deepEqual(res.preferences, createDefaultPreferences())
    }
  })

  it('handles missing properties, malformed nested objects, and strips unexpected properties', () => {
    const missingBoth = validateAndNormalizePreferences({ version: 1 })
    assert.equal(missingBoth.status, 'normalized')
    assert.deepEqual(missingBoth.issues, ['invalid-appearance-mode', 'invalid-wallpaper-mode'])
    assert.deepEqual(missingBoth.preferences, createDefaultPreferences())

    const malformedNested = validateAndNormalizePreferences({
      version: 1,
      appearance: [],
      wallpaper: null,
    })
    assert.equal(malformedNested.status, 'normalized')
    assert.deepEqual(malformedNested.issues, ['invalid-appearance-mode', 'invalid-wallpaper-mode'])
    assert.deepEqual(malformedNested.preferences, createDefaultPreferences())

    const extraFields = validateAndNormalizePreferences({
      version: 1,
      unexpectedRoot: true,
      appearance: { mode: 'dark', isDark: true },
      wallpaper: { mode: 'default', presetId: 'slate-mist', assetId: 'wp-1', objectUrl: 'blob:x' },
    })
    assert.equal(extraFields.status, 'valid')
    assert.deepEqual(extraFields.preferences, {
      appearance: { mode: 'dark' },
      wallpaper: { mode: 'default' },
    })
    assert.deepEqual(Object.keys(extraFields.preferences), ['appearance', 'wallpaper'])
    assert.deepEqual(Object.keys(extraFields.preferences.appearance), ['mode'])
    assert.deepEqual(Object.keys(extraFields.preferences.wallpaper), ['mode'])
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

    const unknownWallpaperMode = validateAndNormalizePreferences({
      version: 1,
      appearance: { mode: 'light' },
      wallpaper: { mode: 'video' },
    })
    assert.equal(unknownWallpaperMode.status, 'normalized')
    assert.deepEqual(unknownWallpaperMode.issues, ['invalid-wallpaper-mode'])
    assert.deepEqual(unknownWallpaperMode.preferences, {
      appearance: { mode: 'light' },
      wallpaper: { mode: 'default' },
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

    const badGradientPreset = validateAndNormalizePreferences({
      version: 1,
      appearance: { mode: 'oled' },
      wallpaper: { mode: 'gradient', presetId: 'non-existent' },
    })
    assert.equal(badGradientPreset.status, 'normalized')
    assert.deepEqual(badGradientPreset.issues, ['unknown-wallpaper-preset'])
    assert.deepEqual(badGradientPreset.preferences.wallpaper, { mode: 'default' })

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

  it('defensively sanitizes malformed runtime objects during serialization', () => {
    const unsafe = {
      appearance: { mode: 'invalid-mode' as AppearanceMode },
      wallpaper: { mode: 'image', assetId: 'blob:http://bad' },
    } as DesktopPreferences

    const persisted = toPersistedPreferencesV1(unsafe)
    assert.deepEqual(persisted, {
      version: 1,
      appearance: { mode: 'system' },
      wallpaper: { mode: 'default' },
    })
  })
})

describe('Preferences State Transitions & Immutability', () => {
  it('transitions cleanly across all modes and ignores invalid runtime inputs', () => {
    const initial = createDefaultPreferences()

    const dark = setAppearanceModeInPreferences(initial, 'dark')
    assert.equal(dark.appearance.mode, 'dark')
    assert.equal(initial.appearance.mode, 'system')
    assert.equal(setAppearanceModeInPreferences(dark, 'dark'), dark)
    assert.equal(setAppearanceModeInPreferences(dark, 'invalid' as AppearanceMode), dark)

    const solid = setSolidWallpaperInPreferences(dark, 'midnight-ink')
    assert.deepEqual(solid.wallpaper, { mode: 'solid', presetId: 'midnight-ink' })
    assert.equal(solid.appearance.mode, 'dark')
    assert.equal(setSolidWallpaperInPreferences(solid, 'midnight-ink'), solid)
    assert.equal(
      setSolidWallpaperInPreferences(solid, 'horizon-mist' as unknown as SolidWallpaperPresetId),
      solid,
    )

    const gradient = setGradientWallpaperInPreferences(solid, 'nordic-dusk')
    assert.deepEqual(gradient.wallpaper, { mode: 'gradient', presetId: 'nordic-dusk' })
    assert.equal(
      setGradientWallpaperInPreferences(
        gradient,
        'slate-mist' as unknown as GradientWallpaperPresetId,
      ),
      gradient,
    )

    const image = setImageWallpaperInPreferences(gradient, 'wp-asset-42')
    assert.deepEqual(image.wallpaper, { mode: 'image', assetId: 'wp-asset-42' })

    // Invalid assetId is safely ignored without corrupting current state
    assert.equal(setImageWallpaperInPreferences(image, 'blob:https://bad'), image)
    assert.equal(setImageWallpaperInPreferences(image, 'bad..id'), image)

    const resetWp = resetWallpaperInPreferences(image)
    assert.deepEqual(resetWp.wallpaper, { mode: 'default' })
    assert.equal(resetWp.appearance.mode, 'dark')
    assert.equal(setDefaultWallpaperInPreferences(resetWp), resetWp)

    const resetAll = resetAllPreferences()
    assert.deepEqual(resetAll, createDefaultPreferences())
  })

  it('produces deeply independent nested objects so external mutation cannot leak across states', () => {
    const base = setSolidWallpaperInPreferences(createDefaultPreferences(), 'slate-mist')
    const afterAppearanceChange = setAppearanceModeInPreferences(base, 'oled')

    assert.notEqual(afterAppearanceChange.appearance, base.appearance)
    assert.notEqual(afterAppearanceChange.wallpaper, base.wallpaper)

    // Simulate an external mutation on the previous state's nested objects
    ;(base.wallpaper as { presetId: string }).presetId = 'mutated'
    ;(base.appearance as { mode: string }).mode = 'mutated'

    assert.deepEqual(afterAppearanceChange, {
      appearance: { mode: 'oled' },
      wallpaper: { mode: 'solid', presetId: 'slate-mist' },
    })

    const afterWallpaperChange = setImageWallpaperInPreferences(afterAppearanceChange, 'wp-99')
    assert.notEqual(afterWallpaperChange.appearance, afterAppearanceChange.appearance)
    assert.notEqual(afterWallpaperChange.wallpaper, afterAppearanceChange.wallpaper)
  })

  it('safely recovers without throwing when transitions receive malformed runtime state', () => {
    // 1. Invalid wallpaper discriminant passed into setAppearanceModeInPreferences
    const badWallpaperMode = {
      appearance: { mode: 'light' },
      wallpaper: { mode: 'video', url: 'https://example.com/v.mp4' },
    } as unknown as DesktopPreferences
    const afterAppearance = setAppearanceModeInPreferences(badWallpaperMode, 'dark')
    assert.deepEqual(afterAppearance, {
      appearance: { mode: 'dark' },
      wallpaper: { mode: 'default' },
    })
    assert.equal(
      validateAndNormalizePreferences(toPersistedPreferencesV1(afterAppearance)).status,
      'valid',
    )

    // 2. Malformed appearance mode passed into wallpaper transition functions
    const badAppearance = {
      appearance: { mode: 'neon' },
      wallpaper: { mode: 'solid', presetId: 'slate-mist' },
    } as unknown as DesktopPreferences

    const afterSolid = setSolidWallpaperInPreferences(badAppearance, 'deep-slate')
    assert.deepEqual(afterSolid, {
      appearance: { mode: 'system' },
      wallpaper: { mode: 'solid', presetId: 'deep-slate' },
    })

    const afterGradient = setGradientWallpaperInPreferences(badAppearance, 'nordic-dusk')
    assert.deepEqual(afterGradient, {
      appearance: { mode: 'system' },
      wallpaper: { mode: 'gradient', presetId: 'nordic-dusk' },
    })

    const afterImage = setImageWallpaperInPreferences(badAppearance, 'wp-safe-1')
    assert.deepEqual(afterImage, {
      appearance: { mode: 'system' },
      wallpaper: { mode: 'image', assetId: 'wp-safe-1' },
    })

    const afterDefault = setDefaultWallpaperInPreferences(badAppearance)
    assert.deepEqual(afterDefault, {
      appearance: { mode: 'system' },
      wallpaper: { mode: 'default' },
    })

    // 3. Null or malformed nested preference objects preserve valid sibling & sanitize bad sibling
    const nullWallpaper = {
      appearance: { mode: 'oled' },
      wallpaper: null,
    } as unknown as DesktopPreferences
    assert.deepEqual(setAppearanceModeInPreferences(nullWallpaper, 'oled'), {
      appearance: { mode: 'oled' },
      wallpaper: { mode: 'default' },
    })

    const nullAppearance = {
      appearance: null,
      wallpaper: { mode: 'gradient', presetId: 'indigo-night' },
    } as unknown as DesktopPreferences
    assert.deepEqual(setAppearanceModeInPreferences(nullAppearance, 'invalid' as AppearanceMode), {
      appearance: { mode: 'system' },
      wallpaper: { mode: 'gradient', presetId: 'indigo-night' },
    })

    const nullRoot = null as unknown as DesktopPreferences
    assert.deepEqual(setSolidWallpaperInPreferences(nullRoot, 'warm-stone'), {
      appearance: { mode: 'system' },
      wallpaper: { mode: 'solid', presetId: 'warm-stone' },
    })
  })
})
