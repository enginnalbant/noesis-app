import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  GRADIENT_WALLPAPER_PRESET_IDS,
  SOLID_WALLPAPER_PRESET_IDS,
  type WallpaperConfig,
} from '../preferences/types.ts'
import { BUILTIN_WALLPAPER_PRESETS } from '../preferences/preferencesModel.ts'
import {
  ALL_WALLPAPER_PRESETS,
  getWallpaperPresetById,
  GRADIENT_WALLPAPER_CATALOG,
  resolveWallpaperRenderState,
  SOLID_WALLPAPER_CATALOG,
} from '../wallpaper/wallpaperPresets.ts'

describe('Built-in Wallpaper Preset Catalog', () => {
  it('matches accepted Step 02 preset IDs 1:1 with unique, stable identifiers', () => {
    assert.deepEqual(Object.keys(SOLID_WALLPAPER_CATALOG), [...SOLID_WALLPAPER_PRESET_IDS])
    assert.deepEqual(Object.keys(GRADIENT_WALLPAPER_CATALOG), [...GRADIENT_WALLPAPER_PRESET_IDS])

    const allIds = ALL_WALLPAPER_PRESETS.map((p) => p.id)
    assert.equal(new Set(allIds).size, allIds.length)
    assert.deepEqual(
      allIds,
      BUILTIN_WALLPAPER_PRESETS.map((p) => p.id),
    )

    for (const id of SOLID_WALLPAPER_PRESET_IDS) {
      const preset = getWallpaperPresetById(id)
      assert.equal(preset?.mode, 'solid')
      assert.equal(preset?.id, id)
    }

    for (const id of GRADIENT_WALLPAPER_PRESET_IDS) {
      const preset = getWallpaperPresetById(id)
      assert.equal(preset?.mode, 'gradient')
      assert.equal(preset?.id, id)
    }

    assert.equal(getWallpaperPresetById('non-existent'), undefined)
  })
})

describe('Wallpaper Render State Resolution', () => {
  it('resolves default and omitted wallpaper configs to default mode with no fallback error', () => {
    assert.deepEqual(resolveWallpaperRenderState(undefined), {
      mode: 'default',
      presetId: null,
      fallbackReason: 'none',
    })
    assert.deepEqual(resolveWallpaperRenderState({ mode: 'default' }), {
      mode: 'default',
      presetId: null,
      fallbackReason: 'none',
    })
  })

  it('resolves every supported solid preset accurately', () => {
    for (const id of SOLID_WALLPAPER_PRESET_IDS) {
      assert.deepEqual(resolveWallpaperRenderState({ mode: 'solid', presetId: id }), {
        mode: 'solid',
        presetId: id,
        fallbackReason: 'none',
      })
    }
  })

  it('resolves every supported gradient preset accurately', () => {
    for (const id of GRADIENT_WALLPAPER_PRESET_IDS) {
      assert.deepEqual(resolveWallpaperRenderState({ mode: 'gradient', presetId: id }), {
        mode: 'gradient',
        presetId: id,
        fallbackReason: 'none',
      })
    }
  })

  it('falls back safely to default on unknown or mismatched preset identifiers', () => {
    assert.deepEqual(
      resolveWallpaperRenderState({
        mode: 'solid',
        presetId: 'horizon-mist',
      } as unknown as WallpaperConfig),
      { mode: 'default', presetId: null, fallbackReason: 'unknown-preset' },
    )

    assert.deepEqual(
      resolveWallpaperRenderState({
        mode: 'gradient',
        presetId: 'slate-mist',
      } as unknown as WallpaperConfig),
      { mode: 'default', presetId: null, fallbackReason: 'unknown-preset' },
    )

    assert.deepEqual(
      resolveWallpaperRenderState({
        mode: 'solid',
        presetId: 'unknown-id',
      } as unknown as WallpaperConfig),
      { mode: 'default', presetId: null, fallbackReason: 'unknown-preset' },
    )
  })

  it('falls back safely on malformed runtime wallpaper configurations', () => {
    for (const malformed of [null, 42, 'solid', [], { mode: 'video' }, {}]) {
      assert.deepEqual(resolveWallpaperRenderState(malformed as unknown as WallpaperConfig), {
        mode: 'default',
        presetId: null,
        fallbackReason: 'invalid-config',
      })
    }
  })

  it('falls back safely for Step 02 image configs while local image rendering is deferred to Step 05', () => {
    assert.deepEqual(resolveWallpaperRenderState({ mode: 'image', assetId: 'wp-local-001' }), {
      mode: 'default',
      presetId: null,
      fallbackReason: 'image-deferred',
    })
  })
})

describe('DesktopWallpaper & DesktopCanvas Component Structure Contracts', () => {
  const wallpaperSfc = readFileSync(
    new URL('../wallpaper/DesktopWallpaper.vue', import.meta.url),
    'utf8',
  )
  const canvasSfc = readFileSync(new URL('../DesktopCanvas.vue', import.meta.url), 'utf8')

  it('enforces decorative semantics, non-interactive pointer behavior, and CSS coverage for all presets', () => {
    assert.match(wallpaperSfc, /aria-hidden="true"/)
    assert.match(wallpaperSfc, /data-testid="desktop-wallpaper"/)
    assert.match(wallpaperSfc, /pointer-events:\s*none/)
    assert.match(wallpaperSfc, /@layer blocks/)
    assert.doesNotMatch(wallpaperSfc, /backdrop-filter/)

    for (const id of SOLID_WALLPAPER_PRESET_IDS) {
      assert.ok(
        wallpaperSfc.includes(`data-wallpaper-preset='${id}'`),
        `Missing CSS rule for solid preset "${id}"`,
      )
    }
    for (const id of GRADIENT_WALLPAPER_PRESET_IDS) {
      assert.ok(
        wallpaperSfc.includes(`data-wallpaper-preset='${id}'`),
        `Missing CSS rule for gradient preset "${id}"`,
      )
    }
  })

  it('preserves DesktopCanvas semantics and keeps wallpaper behind widgets and overlays', () => {
    assert.match(canvasSfc, /<main[\s\S]*aria-label="NOESIS Desktop Canvas"/)
    assert.match(canvasSfc, /data-testid="desktop-canvas"/)
    assert.match(canvasSfc, /<DesktopWallpaper\b/)

    const wallpaperIndex = canvasSfc.indexOf('<DesktopWallpaper')
    const widgetIndex = canvasSfc.indexOf('<WidgetFrame')
    const menuIndex = canvasSfc.indexOf('<WidgetContextMenu')
    const barIndex = canvasSfc.indexOf('<WorkspaceBar')

    assert.ok(wallpaperIndex > -1 && widgetIndex > wallpaperIndex)
    assert.ok(menuIndex > widgetIndex && barIndex > menuIndex)
  })
})
