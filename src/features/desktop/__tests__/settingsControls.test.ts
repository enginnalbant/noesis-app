import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  GRADIENT_WALLPAPER_PRESET_IDS,
  SOLID_WALLPAPER_PRESET_IDS,
  type WallpaperAssetId,
  type WallpaperAssetRecord,
  type WallpaperAssetRepository,
} from '../preferences/types.ts'
import {
  createAppearanceController,
  type MediaQueryListener,
} from '../preferences/appearanceController.ts'
import {
  createPreferencesStore,
  formatWallpaperErrorMessage,
} from '../preferences/usePreferencesStore.ts'
import { createWallpaperAssetLifecycle } from '../wallpaper/wallpaperAssetLifecycle.ts'
import { createWallpaperUrlManager } from '../wallpaper/wallpaperUrlManager.ts'
import {
  MAX_WALLPAPER_BYTES,
  MAX_WALLPAPER_DIMENSION,
  WallpaperOperationError,
} from '../wallpaper/validateWallpaper.ts'

function createFakeThemeEnv(initialDark = false) {
  let themeAttr: string | null = null
  let matches = initialDark
  const listeners = new Set<MediaQueryListener>()

  const target = {
    setAttribute(_name: string, value: string) {
      themeAttr = value
    },
    removeAttribute() {
      themeAttr = null
    },
  }

  const mql = {
    get matches() {
      return matches
    },
    addEventListener(_type: 'change', listener: MediaQueryListener) {
      listeners.add(listener)
    },
    removeEventListener(_type: 'change', listener: MediaQueryListener) {
      listeners.delete(listener)
    },
  }

  return {
    target,
    matchMedia: () => mql,
    getThemeAttr: () => themeAttr,
    listenerCount: () => listeners.size,
    setSystemDark(nextDark: boolean) {
      matches = nextDark
      for (const listener of Array.from(listeners)) {
        listener({ matches: nextDark })
      }
    },
  }
}

function createMemoryRepo(options?: {
  available?: boolean
  failPut?: WallpaperOperationError | null
  failGet?: WallpaperOperationError | null
  failDelete?: WallpaperOperationError | null
  putDelayMs?: number
}) {
  const records = new Map<WallpaperAssetId, WallpaperAssetRecord>()
  const repo: WallpaperAssetRepository & {
    listIds: () => Promise<WallpaperAssetId[]>
    close: () => void
  } = {
    isAvailable: () => options?.available ?? true,
    async get(assetId) {
      if (options?.failGet) throw options.failGet
      return records.get(assetId) ?? null
    },
    async put(record) {
      if (options?.putDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, options.putDelayMs))
      }
      if (options?.failPut) throw options.failPut
      records.set(record.metadata.id, record)
    },
    async delete(assetId) {
      if (options?.failDelete) throw options.failDelete
      records.delete(assetId)
    },
    async listIds() {
      return Array.from(records.keys())
    },
    close() {},
  }
  return { repo, records }
}

function createFakeUrlTools() {
  let seq = 0
  const created: string[] = []
  const revoked: string[] = []
  const manager = createWallpaperUrlManager({
    createObjectURL() {
      seq += 1
      const url = `blob:noesis-test/${seq}`
      created.push(url)
      return url
    },
    revokeObjectURL(url) {
      revoked.push(url)
    },
  })
  return { manager, created, revoked }
}

function makeJpegBlob(): Blob {
  return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])], {
    type: 'image/jpeg',
  })
}

function makePngBlob(): Blob {
  return new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])], {
    type: 'image/png',
  })
}

function makeWebpBlob(): Blob {
  return new Blob(
    [new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])],
    { type: 'image/webp' },
  )
}

describe('Step 07 — Appearance Controls & Controller Integration', () => {
  it('selects all four modes, tracks OS changes only in System mode, and keeps listener count stable', () => {
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
      initialMode: 'system',
    })
    const { repo } = createMemoryRepo()
    const { manager } = createFakeUrlTools()
    const store = createPreferencesStore({
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: repo,
        decodeDimensions: async () => ({ width: 1920, height: 1080 }),
      }),
      urlManager: manager,
    })

    // Default System mode follows OS light -> dark while selected preference remains 'system'
    assert.equal(store.preferences.value.appearance.mode, 'system')
    assert.equal(store.resolvedAppearance.value, 'light')
    assert.equal(env.getThemeAttr(), null)
    assert.equal(env.listenerCount(), 1)

    env.setSystemDark(true)
    assert.equal(store.preferences.value.appearance.mode, 'system')
    assert.equal(store.resolvedAppearance.value, 'dark')

    // Explicit Light ignores OS changes
    store.setAppearanceMode('light')
    assert.equal(store.preferences.value.appearance.mode, 'light')
    assert.equal(store.resolvedAppearance.value, 'light')
    assert.equal(env.getThemeAttr(), 'light')
    assert.equal(env.listenerCount(), 0)
    env.setSystemDark(false)
    assert.equal(store.resolvedAppearance.value, 'light')

    // Explicit Dark ignores OS changes
    store.setAppearanceMode('dark')
    assert.equal(store.preferences.value.appearance.mode, 'dark')
    assert.equal(store.resolvedAppearance.value, 'dark')
    assert.equal(env.getThemeAttr(), 'dark')

    // Explicit OLED ignores OS changes
    store.setAppearanceMode('oled')
    assert.equal(store.preferences.value.appearance.mode, 'oled')
    assert.equal(store.resolvedAppearance.value, 'oled')
    assert.equal(env.getThemeAttr(), 'oled')
    env.setSystemDark(true)
    assert.equal(store.resolvedAppearance.value, 'oled')

    // Switching back to System resumes OS tracking without duplicating listeners
    store.setAppearanceMode('system')
    store.setAppearanceMode('system')
    assert.equal(store.preferences.value.appearance.mode, 'system')
    assert.equal(store.resolvedAppearance.value, 'dark')
    assert.equal(env.getThemeAttr(), null)
    assert.equal(env.listenerCount(), 1)

    store.dispose()
    controller.dispose()
    assert.equal(env.listenerCount(), 0)
  })
})

describe('Step 07 — Built-in & Local Image Wallpaper Controls', () => {
  it('supports Default and all 8 built-in solid and gradient presets', async () => {
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
    })
    const { repo } = createMemoryRepo()
    const { manager } = createFakeUrlTools()
    const store = createPreferencesStore({
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: repo,
        decodeDimensions: async () => ({ width: 1920, height: 1080 }),
      }),
      urlManager: manager,
    })

    for (const id of SOLID_WALLPAPER_PRESET_IDS) {
      assert.equal(await store.setSolidWallpaper(id), true)
      assert.deepEqual(store.preferences.value.wallpaper, { mode: 'solid', presetId: id })
    }

    for (const id of GRADIENT_WALLPAPER_PRESET_IDS) {
      assert.equal(await store.setGradientWallpaper(id), true)
      assert.deepEqual(store.preferences.value.wallpaper, { mode: 'gradient', presetId: id })
    }

    assert.equal(await store.setDefaultWallpaper(), true)
    assert.deepEqual(store.preferences.value.wallpaper, { mode: 'default' })

    store.dispose()
    controller.dispose()
  })

  it('imports JPEG, PNG, and WebP, replaces safely, and cleans up previous asset and object URL', async () => {
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
    })
    const { repo, records } = createMemoryRepo()
    const { manager, created, revoked } = createFakeUrlTools()
    let idSeq = 0
    const store = createPreferencesStore({
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: repo,
        decodeDimensions: async () => ({ width: 2560, height: 1440 }),
        generateAssetId: () => `wp-test-${++idSeq}`,
      }),
      urlManager: manager,
    })

    // JPEG import
    assert.equal(await store.applyLocalImageWallpaper(makeJpegBlob()), true)
    assert.deepEqual(store.preferences.value.wallpaper, { mode: 'image', assetId: 'wp-test-1' })
    assert.equal(store.activeImageUrl.value, created[0])
    assert.equal(store.activeImageMetadata.value?.mimeType, 'image/jpeg')
    assert.equal(records.has('wp-test-1'), true)

    // Replace with PNG: old asset & URL cleaned up after commit
    assert.equal(await store.applyLocalImageWallpaper(makePngBlob()), true)
    assert.deepEqual(store.preferences.value.wallpaper, { mode: 'image', assetId: 'wp-test-2' })
    assert.equal(store.activeImageUrl.value, created[1])
    assert.equal(records.has('wp-test-1'), false)
    assert.equal(records.has('wp-test-2'), true)
    assert.deepEqual(revoked, [created[0]])

    // Replace with WebP
    assert.equal(await store.applyLocalImageWallpaper(makeWebpBlob()), true)
    assert.deepEqual(store.preferences.value.wallpaper, { mode: 'image', assetId: 'wp-test-3' })
    assert.equal(store.activeImageMetadata.value?.mimeType, 'image/webp')
    assert.equal(records.size, 1)

    // Remove transitions preference to default before deleting stored asset and revoking URL
    assert.equal(await store.removeImageWallpaper(), true)
    assert.deepEqual(store.preferences.value.wallpaper, { mode: 'default' })
    assert.equal(store.activeImageUrl.value, null)
    assert.equal(store.activeImageMetadata.value, null)
    assert.equal(records.size, 0)
    assert.equal(manager.size(), 0)

    store.dispose()
    controller.dispose()
  })

  it('rejects unsupported, mismatched, empty, oversized, excessive-dimension, and corrupt files while preserving previous wallpaper', async () => {
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
    })
    const { repo, records } = createMemoryRepo()
    const { manager } = createFakeUrlTools()
    let nextDims = { width: 1920, height: 1080 }
    let shouldFailDecode = false
    let idSeq = 0

    const store = createPreferencesStore({
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: repo,
        decodeDimensions: async () => {
          if (shouldFailDecode) throw new Error('corrupt')
          return nextDims
        },
        generateAssetId: () => `wp-safe-${++idSeq}`,
      }),
      urlManager: manager,
    })

    // Start with a valid active wallpaper
    assert.equal(await store.applyLocalImageWallpaper(makePngBlob()), true)
    const activeId = 'wp-safe-1'
    const activeUrl = store.activeImageUrl.value
    assert.ok(activeUrl)

    // SVG rejected
    const svgBlob = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], {
      type: 'image/svg+xml',
    })
    assert.equal(await store.applyLocalImageWallpaper(svgBlob), false)
    assert.equal(store.wallpaperError.value, formatWallpaperErrorMessage('unsupported-format'))

    // Mismatched MIME/magic bytes rejected
    const spoofedPng = new Blob(['not a png'], { type: 'image/png' })
    assert.equal(await store.applyLocalImageWallpaper(spoofedPng), false)
    assert.equal(store.wallpaperError.value, formatWallpaperErrorMessage('unsupported-format'))

    // Empty file rejected
    const emptyPng = new Blob([], { type: 'image/png' })
    assert.equal(await store.applyLocalImageWallpaper(emptyPng), false)
    assert.equal(store.wallpaperError.value, formatWallpaperErrorMessage('empty-file'))

    // Oversized file rejected
    const oversized = new Blob([new Uint8Array(MAX_WALLPAPER_BYTES + 1)], { type: 'image/png' })
    assert.equal(await store.applyLocalImageWallpaper(oversized), false)
    assert.equal(store.wallpaperError.value, formatWallpaperErrorMessage('file-too-large'))

    // Excessive dimensions rejected
    nextDims = { width: MAX_WALLPAPER_DIMENSION + 1, height: 1000 }
    assert.equal(await store.applyLocalImageWallpaper(makePngBlob()), false)
    assert.equal(store.wallpaperError.value, formatWallpaperErrorMessage('dimensions-too-large'))

    // Excessive decoded pixel count rejected (even when each side <= MAX_WALLPAPER_DIMENSION)
    nextDims = { width: 6000, height: 6000 }
    assert.equal(await store.applyLocalImageWallpaper(makePngBlob()), false)
    assert.equal(store.wallpaperError.value, formatWallpaperErrorMessage('dimensions-too-large'))

    // Corrupt/undecodable file rejected
    nextDims = { width: 1920, height: 1080 }
    shouldFailDecode = true
    assert.equal(await store.applyLocalImageWallpaper(makePngBlob()), false)
    assert.equal(store.wallpaperError.value, formatWallpaperErrorMessage('decode-failed'))

    // Original active wallpaper, URL, and stored record are all untouched
    assert.deepEqual(store.preferences.value.wallpaper, { mode: 'image', assetId: activeId })
    assert.equal(store.activeImageUrl.value, activeUrl)
    assert.equal(records.has(activeId), true)
    assert.equal(records.size, 1)

    // Switching from active local image to a built-in preset transitions preference before deleting asset
    assert.equal(await store.setSolidWallpaper('deep-slate'), true)
    assert.deepEqual(store.preferences.value.wallpaper, {
      mode: 'solid',
      presetId: 'deep-slate',
    })
    assert.equal(store.activeImageUrl.value, null)
    assert.equal(records.has(activeId), false)
    assert.equal(manager.size(), 0)

    store.dispose()
    controller.dispose()
  })

  it('preserves active wallpaper on storage failure, keeps Appearance usable while busy, and handles cleanup failure safely', async () => {
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
    })

    // 1. Storage write failure preserves previous wallpaper
    const failingWrite = createMemoryRepo({
      failPut: new WallpaperOperationError('quota-exceeded', 'Quota'),
    })
    const { manager: m1 } = createFakeUrlTools()
    const store1 = createPreferencesStore({
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: failingWrite.repo,
        decodeDimensions: async () => ({ width: 1280, height: 720 }),
      }),
      urlManager: m1,
    })
    await store1.setSolidWallpaper('deep-slate')
    assert.equal(await store1.applyLocalImageWallpaper(makeJpegBlob()), false)
    assert.equal(store1.wallpaperError.value, formatWallpaperErrorMessage('quota-exceeded'))
    assert.deepEqual(store1.preferences.value.wallpaper, {
      mode: 'solid',
      presetId: 'deep-slate',
    })
    store1.dispose()

    // 2. Busy guard blocks duplicate wallpaper writes while Appearance remains responsive
    const slowRepo = createMemoryRepo({ putDelayMs: 25 })
    const { manager: m2 } = createFakeUrlTools()
    const store2 = createPreferencesStore({
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: slowRepo.repo,
        decodeDimensions: async () => ({ width: 1280, height: 720 }),
      }),
      urlManager: m2,
    })
    const firstBlob = makeJpegBlob()
    const firstOp = store2.applyLocalImageWallpaper(firstBlob)
    assert.equal(store2.wallpaperBusy.value, true)
    // Duplicate submission of the exact same file event is rejected while busy
    assert.equal(await store2.applyLocalImageWallpaper(firstBlob), false)
    // Appearance controls still work while wallpaper is applying
    store2.setAppearanceMode('oled')
    assert.equal(store2.preferences.value.appearance.mode, 'oled')
    assert.equal(await firstOp, true)
    assert.equal(store2.wallpaperBusy.value, false)
    store2.dispose()

    // 3. Delete failure after preference transition reports notice without dangling preference
    const deleteFailRepo = createMemoryRepo({
      failDelete: new WallpaperOperationError('delete-failed', 'Locked'),
    })
    const { manager: m3 } = createFakeUrlTools()
    const store3 = createPreferencesStore({
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: deleteFailRepo.repo,
        decodeDimensions: async () => ({ width: 1280, height: 720 }),
      }),
      urlManager: m3,
    })
    assert.equal(await store3.applyLocalImageWallpaper(makePngBlob()), true)
    assert.equal(await store3.removeImageWallpaper(), true)
    assert.deepEqual(store3.preferences.value.wallpaper, { mode: 'default' })
    assert.equal(store3.activeImageUrl.value, null)
    assert.match(store3.wallpaperNotice.value ?? '', /could not be cleaned up/i)
    store3.dispose()

    controller.dispose()
  })
})

describe('Step 07 — Component & Boundary Contracts', () => {
  const appearanceSfc = readFileSync(
    new URL('../components/AppearanceSettingsSection.vue', import.meta.url),
    'utf8',
  )
  const wallpaperSfc = readFileSync(
    new URL('../components/WallpaperSettingsSection.vue', import.meta.url),
    'utf8',
  )

  it('keeps UI components free of direct storage, object URL, or root theme manipulation', () => {
    assert.match(appearanceSfc, /type="radio"/)
    assert.match(appearanceSfc, /name="appearance-mode"/)
    assert.doesNotMatch(appearanceSfc, /localStorage|indexedDB|data-theme|createObjectURL/)

    assert.match(wallpaperSfc, /ALL_WALLPAPER_PRESETS/)
    assert.match(wallpaperSfc, /accept="image\/jpeg,image\/png,image\/webp"/)
    assert.match(wallpaperSfc, /input\.value = ''/)
    assert.match(wallpaperSfc, /role="status"/)
    assert.match(wallpaperSfc, /role="alert"/)
    assert.doesNotMatch(wallpaperSfc, /localStorage|indexedDB|createObjectURL|#[0-9a-fA-F]{3,6}/)
  })
})
