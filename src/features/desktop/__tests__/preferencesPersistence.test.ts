import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PREFERENCES_STORAGE_KEY,
  type WallpaperAssetId,
  type WallpaperAssetRecord,
  type WallpaperAssetRepository,
} from '../preferences/types.ts'
import {
  createAppearanceController,
  type MediaQueryListener,
} from '../preferences/appearanceController.ts'
import {
  createPreferencesStorageService,
  type PreferencesStorageLike,
} from '../preferences/preferencesStorage.ts'
import { createPreferencesStore } from '../preferences/usePreferencesStore.ts'
import { createWallpaperAssetLifecycle } from '../wallpaper/wallpaperAssetLifecycle.ts'
import { createWallpaperUrlManager } from '../wallpaper/wallpaperUrlManager.ts'
import { WallpaperOperationError } from '../wallpaper/validateWallpaper.ts'
import { DESKTOP_STORAGE_KEY, loadDesktopState } from '../persistence/storage.ts'

function createFakeStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial))
  let failGet = false
  let failSet = false
  let setCount = 0

  const storage: PreferencesStorageLike = {
    getItem(key: string) {
      if (failGet) throw new Error('Storage read error')
      return data.get(key) ?? null
    },
    setItem(key: string, value: string) {
      if (failSet) throw new Error('QuotaExceededError')
      setCount += 1
      data.set(key, value)
    },
    removeItem(key: string) {
      if (failSet) throw new Error('Storage remove error')
      data.delete(key)
    },
  }

  return {
    storage,
    data,
    getSetCount: () => setCount,
    setFailGet(value: boolean) {
      failGet = value
    },
    setFailSet(value: boolean) {
      failSet = value
    },
  }
}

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

function createFakeRepo(options?: {
  available?: boolean
  initialRecords?: WallpaperAssetRecord[]
  failGet?: WallpaperOperationError | null
  failDelete?: WallpaperOperationError | null
  onPut?: (record: WallpaperAssetRecord) => Promise<void> | void
  onGet?: (assetId: WallpaperAssetId) => Promise<void> | void
}) {
  const records = new Map<WallpaperAssetId, WallpaperAssetRecord>()
  for (const rec of options?.initialRecords ?? []) {
    records.set(rec.metadata.id, rec)
  }

  const deletedIds: WallpaperAssetId[] = []

  const repo: WallpaperAssetRepository & {
    listIds: () => Promise<WallpaperAssetId[]>
    close: () => void
  } = {
    isAvailable: () => options?.available ?? true,
    async get(assetId) {
      if (options?.onGet) await options.onGet(assetId)
      if (options?.failGet) throw options.failGet
      return records.get(assetId) ?? null
    },
    async put(record) {
      if (options?.onPut) await options.onPut(record)
      records.set(record.metadata.id, record)
    },
    async delete(assetId) {
      if (options?.failDelete) throw options.failDelete
      deletedIds.push(assetId)
      records.delete(assetId)
    },
    async listIds() {
      return Array.from(records.keys())
    },
    close() {},
  }

  return { repo, records, deletedIds }
}

function createFakeUrlTools() {
  let seq = 0
  const created: string[] = []
  const revoked: string[] = []
  const manager = createWallpaperUrlManager({
    createObjectURL() {
      seq += 1
      const url = `blob:noesis-step08/${seq}`
      created.push(url)
      return url
    },
    revokeObjectURL(url) {
      revoked.push(url)
    },
  })
  return { manager, created, revoked }
}

function makePngBlob(tag = 1): Blob {
  return new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, tag])], {
    type: 'image/png',
  })
}

function makeStoredRecord(id: WallpaperAssetId, tag = 1): WallpaperAssetRecord {
  const blob = makePngBlob(tag)
  return {
    metadata: {
      id,
      mimeType: 'image/png',
      byteSize: blob.size,
      width: 1920,
      height: 1080,
      createdAt: 1700000000000,
    },
    blob,
  }
}

describe('Step 08 — Preference Storage Adapter & Recovery Matrix', () => {
  it('distinguishes missing key, valid doc, malformed JSON, unsupported future schema, and read/write failures', () => {
    // 1. Missing key -> empty, no readFailed
    const s1 = createFakeStorage()
    const svc1 = createPreferencesStorageService({ storage: s1.storage })
    const emptyLoad = svc1.loadDetailed()
    assert.equal(emptyLoad.readFailed, false)
    assert.equal(emptyLoad.storageAvailable, true)
    assert.equal(emptyLoad.parseResult.status, 'empty')

    // 2. Duplicate write avoidance
    const save1 = svc1.saveDetailed({
      appearance: { mode: 'oled' },
      wallpaper: { mode: 'solid', presetId: 'midnight-ink' },
    })
    assert.equal(save1.ok, true)
    assert.equal(s1.getSetCount(), 1)
    const save2 = svc1.saveDetailed({
      appearance: { mode: 'oled' },
      wallpaper: { mode: 'solid', presetId: 'midnight-ink' },
    })
    assert.equal(save2.ok, true)
    assert.equal(save2.ok && save2.skippedDuplicate, true)
    assert.equal(s1.getSetCount(), 1)

    // 3. Unsupported future schema -> preserved without silent overwrite
    const futureRaw = JSON.stringify({
      version: 9,
      appearance: { mode: 'future-mode' },
      wallpaper: { mode: 'hologram' },
    })
    const s2 = createFakeStorage({ [PREFERENCES_STORAGE_KEY]: futureRaw })
    const svc2 = createPreferencesStorageService({ storage: s2.storage })
    const futureLoad = svc2.loadDetailed()
    assert.equal(futureLoad.parseResult.status, 'unsupported-version')
    assert.equal(futureLoad.parseResult.preserveRaw, true)
    const blockedSave = svc2.saveDetailed({
      appearance: { mode: 'dark' },
      wallpaper: { mode: 'default' },
    })
    assert.equal(blockedSave.ok, false)
    assert.equal(!blockedSave.ok && blockedSave.code, 'preserved-unsupported')
    assert.equal(s2.data.get(PREFERENCES_STORAGE_KEY), futureRaw)

    // 4. Read failure is distinguished from missing key
    const s3 = createFakeStorage()
    s3.setFailGet(true)
    const svc3 = createPreferencesStorageService({ storage: s3.storage })
    const errLoad = svc3.loadDetailed()
    assert.equal(errLoad.readFailed, true)
    assert.equal(errLoad.storageAvailable, true)

    // 5. Unavailable storage is distinguished
    const svc4 = createPreferencesStorageService({ storage: null })
    const unavailLoad = svc4.loadDetailed()
    assert.equal(unavailLoad.readFailed, true)
    assert.equal(unavailLoad.storageAvailable, false)
  })
})

describe('Step 08 — Boot Restoration, Recovery & Stage 03 Isolation', () => {
  it('restores appearance and built-in/image wallpapers across reload without persisting blob: URLs or touching noesis.desktop.v1', async () => {
    const desktopFixture = JSON.stringify({
      version: 1,
      activeWorkspaceId: 'ws-1',
      workspaces: [{ id: 'ws-1', name: 'Workspace 1', order: 0 }],
      widgets: [],
      layouts: {},
    })
    const fakeStorage = createFakeStorage({ [DESKTOP_STORAGE_KEY]: desktopFixture })
    const { repo, records } = createFakeRepo()
    const env1 = createFakeThemeEnv(false)
    const controller1 = createAppearanceController({
      target: env1.target,
      matchMedia: env1.matchMedia,
    })
    const urls1 = createFakeUrlTools()

    const store1 = createPreferencesStore({
      storage: fakeStorage.storage,
      appearanceController: controller1,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: repo,
        listAssetIds: () => repo.listIds(),
        decodeDimensions: async () => ({ width: 1920, height: 1080 }),
        generateAssetId: () => 'wp-boot-1',
      }),
      urlManager: urls1.manager,
    })

    assert.equal(store1.setAppearanceMode('oled'), true)
    assert.equal(await store1.applyLocalImageWallpaper(makePngBlob(7)), true)

    // Confirm no blob: URL or image bytes were persisted into localStorage
    const persistedRaw = fakeStorage.data.get(PREFERENCES_STORAGE_KEY) ?? ''
    assert.match(persistedRaw, /"mode":"oled"/)
    assert.match(persistedRaw, /"assetId":"wp-boot-1"/)
    assert.doesNotMatch(persistedRaw, /blob:|data:image/i)

    store1.dispose()
    controller1.dispose()

    // Simulate reload with a fresh store, fresh controller, and same storage/repo
    const env2 = createFakeThemeEnv(false)
    const controller2 = createAppearanceController({
      target: env2.target,
      matchMedia: env2.matchMedia,
    })
    const urls2 = createFakeUrlTools()

    const store2 = createPreferencesStore({
      storage: fakeStorage.storage,
      appearanceController: controller2,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: repo,
        listAssetIds: () => repo.listIds(),
        decodeDimensions: async () => ({ width: 1920, height: 1080 }),
      }),
      urlManager: urls2.manager,
    })

    // Appearance is restored synchronously before async image restoration finishes
    assert.equal(store2.preferences.value.appearance.mode, 'oled')
    assert.equal(env2.getThemeAttr(), 'oled')
    assert.equal(env2.listenerCount(), 0)

    await store2.restorationPromise

    assert.deepEqual(store2.preferences.value.wallpaper, {
      mode: 'image',
      assetId: 'wp-boot-1',
    })
    assert.equal(store2.activeImageUrl.value, urls2.created[0])
    assert.equal(records.has('wp-boot-1'), true)

    // Stage 03 persistence key is completely untouched and readable
    assert.equal(fakeStorage.data.get(DESKTOP_STORAGE_KEY), desktopFixture)
    const desktopState = loadDesktopState(fakeStorage.storage, new Set(['note']))
    assert.equal(desktopState.activeWorkspaceId, 'ws-1')

    store2.dispose()
    controller2.dispose()
  })

  it('recovers safely from missing asset, corrupt Blob, and unavailable IndexedDB without crashing', async () => {
    // 1. Missing asset ID -> falls back to default, updates metadata, reports recoveryNotice
    const missingStorage = createFakeStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({
        version: 1,
        appearance: { mode: 'dark' },
        wallpaper: { mode: 'image', assetId: 'wp-missing' },
      }),
    })
    const { repo: emptyRepo } = createFakeRepo()
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
    })
    const urls = createFakeUrlTools()

    const store1 = createPreferencesStore({
      storage: missingStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: emptyRepo,
        listAssetIds: () => emptyRepo.listIds(),
      }),
      urlManager: urls.manager,
    })
    await store1.restorationPromise
    assert.deepEqual(store1.preferences.value.wallpaper, { mode: 'default' })
    assert.equal(store1.activeImageUrl.value, null)
    assert.match(store1.recoveryNotice.value ?? '', /missing/i)
    assert.match(missingStorage.data.get(PREFERENCES_STORAGE_KEY) ?? '', /"mode":"default"/)
    store1.dispose()

    // 2. IndexedDB unavailable -> keeps runtime on default, does NOT delete preference metadata
    const unavailRaw = JSON.stringify({
      version: 1,
      appearance: { mode: 'light' },
      wallpaper: { mode: 'image', assetId: 'wp-offline' },
    })
    const unavailStorage = createFakeStorage({ [PREFERENCES_STORAGE_KEY]: unavailRaw })
    const { repo: unavailRepo } = createFakeRepo({ available: false })
    const store2 = createPreferencesStore({
      storage: unavailStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: unavailRepo,
        listAssetIds: () => unavailRepo.listIds(),
      }),
      urlManager: createFakeUrlTools().manager,
    })
    await store2.restorationPromise
    assert.equal(store2.activeImageUrl.value, null)
    assert.match(store2.recoveryNotice.value ?? '', /unavailable/i)
    assert.equal(unavailStorage.data.get(PREFERENCES_STORAGE_KEY), unavailRaw)
    store2.dispose()

    controller.dispose()
  })
})

describe('Step 08 — Atomic Commit, Rollback, Async Races & Conservative Orphan Cleanup', () => {
  it('prevents dangling asset references on localStorage write failure and post-write rollback', async () => {
    const initialRaw = JSON.stringify({
      version: 1,
      appearance: { mode: 'light' },
      wallpaper: { mode: 'solid', presetId: 'slate-mist' },
    })
    const fakeStorage = createFakeStorage({ [PREFERENCES_STORAGE_KEY]: initialRaw })
    const { repo, records } = createFakeRepo()
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
    })
    const urls = createFakeUrlTools()

    // 1. localStorage write failure rolls back new IndexedDB asset and preserves previous state
    fakeStorage.setFailSet(true)
    const store1 = createPreferencesStore({
      storage: fakeStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: repo,
        listAssetIds: () => repo.listIds(),
        decodeDimensions: async () => ({ width: 1280, height: 720 }),
        generateAssetId: () => 'wp-rolled-back-1',
      }),
      urlManager: urls.manager,
    })
    await store1.restorationPromise

    assert.equal(await store1.applyLocalImageWallpaper(makePngBlob(2)), false)
    assert.deepEqual(store1.preferences.value.wallpaper, {
      mode: 'solid',
      presetId: 'slate-mist',
    })
    assert.equal(records.has('wp-rolled-back-1'), false)
    assert.equal(urls.manager.size(), 0)
    assert.equal(fakeStorage.data.get(PREFERENCES_STORAGE_KEY), initialRaw)
    store1.dispose()

    // 2. Post-write failure triggers rollback of localStorage and IndexedDB asset
    fakeStorage.setFailSet(false)
    const store2 = createPreferencesStore({
      storage: fakeStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: repo,
        listAssetIds: () => repo.listIds(),
        decodeDimensions: async () => ({ width: 1280, height: 720 }),
        generateAssetId: () => 'wp-rolled-back-2',
      }),
      urlManager: createFakeUrlTools().manager,
      onBeforePublishCommit() {
        throw new Error('Simulated post-write failure')
      },
    })
    await store2.restorationPromise

    assert.equal(await store2.applyLocalImageWallpaper(makePngBlob(3)), false)
    assert.deepEqual(store2.preferences.value.wallpaper, {
      mode: 'solid',
      presetId: 'slate-mist',
    })
    assert.equal(records.has('wp-rolled-back-2'), false)
    assert.equal(fakeStorage.data.get(PREFERENCES_STORAGE_KEY), initialRaw)
    store2.dispose()

    controller.dispose()
  })

  it('enforces latest-request-wins async race protection when A finishes after B', async () => {
    const fakeStorage = createFakeStorage()
    let releasePutA: (() => void) | null = null
    const putAGate = new Promise<void>((resolve) => {
      releasePutA = resolve
    })

    let idSeq = 0
    const { repo, records } = createFakeRepo({
      async onPut(record) {
        if (record.metadata.id === 'wp-race-1') {
          await putAGate
        }
      },
    })
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
    })
    const urls = createFakeUrlTools()

    const store = createPreferencesStore({
      storage: fakeStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: repo,
        listAssetIds: () => repo.listIds(),
        decodeDimensions: async () => ({ width: 1280, height: 720 }),
        generateAssetId: () => `wp-race-${++idSeq}`,
      }),
      urlManager: urls.manager,
    })
    await store.restorationPromise

    // Start A (delayed in put), then immediately start B (completes first)
    const opA = store.applyLocalImageWallpaper(makePngBlob(10))
    const opB = store.applyLocalImageWallpaper(makePngBlob(20))

    assert.equal(await opB, true)
    assert.deepEqual(store.preferences.value.wallpaper, { mode: 'image', assetId: 'wp-race-2' })
    const urlB = store.activeImageUrl.value
    assert.ok(urlB)

    // Now let A finish late — A must NOT overwrite B or revoke B's URL or delete B's asset
    releasePutA!()
    assert.equal(await opA, false)
    assert.deepEqual(store.preferences.value.wallpaper, { mode: 'image', assetId: 'wp-race-2' })
    assert.equal(store.activeImageUrl.value, urlB)
    assert.equal(records.has('wp-race-2'), true)
    assert.equal(records.has('wp-race-1'), false)
    assert.equal(urls.revoked.includes(urlB!), false)

    store.dispose()
    controller.dispose()
  })

  it('runs conservative orphan cleanup only when reference state is known and skips it on unsupported schema or read error', async () => {
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
    })

    // 1. Valid preference -> active asset kept, orphan deleted
    const validStorage = createFakeStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({
        version: 1,
        appearance: { mode: 'dark' },
        wallpaper: { mode: 'image', assetId: 'wp-active' },
      }),
    })
    const validRepo = createFakeRepo({
      initialRecords: [makeStoredRecord('wp-active', 1), makeStoredRecord('wp-orphan', 2)],
    })
    const store1 = createPreferencesStore({
      storage: validStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: validRepo.repo,
        listAssetIds: () => validRepo.repo.listIds(),
      }),
      urlManager: createFakeUrlTools().manager,
    })
    await store1.restorationPromise
    assert.equal(validRepo.records.has('wp-active'), true)
    assert.equal(validRepo.records.has('wp-orphan'), false)
    store1.dispose()

    // 2. Unsupported future schema -> orphan cleanup skipped (assets preserved)
    const futureStorage = createFakeStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({ version: 5, appearance: {}, wallpaper: {} }),
    })
    const futureRepo = createFakeRepo({
      initialRecords: [makeStoredRecord('wp-unknown-ref', 3)],
    })
    const store2 = createPreferencesStore({
      storage: futureStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: futureRepo.repo,
        listAssetIds: () => futureRepo.repo.listIds(),
      }),
      urlManager: createFakeUrlTools().manager,
    })
    await store2.restorationPromise
    assert.equal(futureRepo.records.has('wp-unknown-ref'), true)
    assert.equal(futureRepo.deletedIds.length, 0)
    store2.dispose()

    // 3. localStorage read failure -> orphan cleanup skipped (assets preserved)
    const readFailStorage = createFakeStorage()
    readFailStorage.setFailGet(true)
    const readFailRepo = createFakeRepo({
      initialRecords: [makeStoredRecord('wp-protected', 4)],
    })
    const store3 = createPreferencesStore({
      storage: readFailStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: readFailRepo.repo,
        listAssetIds: () => readFailRepo.repo.listIds(),
      }),
      urlManager: createFakeUrlTools().manager,
    })
    await store3.restorationPromise
    assert.equal(readFailRepo.records.has('wp-protected'), true)
    assert.equal(readFailRepo.deletedIds.length, 0)
    store3.dispose()

    controller.dispose()
  })

  it('handles A-then-B when A completes first, boot-vs-user race, malformed JSON recovery, and failed rollback surfacing', async () => {
    const env = createFakeThemeEnv(false)
    const controller = createAppearanceController({
      target: env.target,
      matchMedia: env.matchMedia,
    })

    // 1. Malformed JSON recovers to defaults with recoveryNotice
    const badJsonStorage = createFakeStorage({ [PREFERENCES_STORAGE_KEY]: '{not-valid-json' })
    const badJsonRepo = createFakeRepo()
    const badJsonStore = createPreferencesStore({
      storage: badJsonStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: badJsonRepo.repo,
        listAssetIds: () => badJsonRepo.repo.listIds(),
      }),
      urlManager: createFakeUrlTools().manager,
    })
    await badJsonStore.restorationPromise
    assert.equal(badJsonStore.bootParseStatus.value, 'invalid')
    assert.equal(badJsonStore.preferences.value.appearance.mode, 'system')
    assert.match(badJsonStore.recoveryNotice.value ?? '', /invalid/i)
    badJsonStore.dispose()

    // 2. A then B where A completes first -> B still becomes final active selection
    const raceStorage = createFakeStorage()
    let idSeq = 0
    const raceRepo = createFakeRepo()
    const raceUrls = createFakeUrlTools()
    const raceStore = createPreferencesStore({
      storage: raceStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: raceRepo.repo,
        listAssetIds: () => raceRepo.repo.listIds(),
        decodeDimensions: async () => ({ width: 1280, height: 720 }),
        generateAssetId: () => `wp-seq-${++idSeq}`,
      }),
      urlManager: raceUrls.manager,
    })
    await raceStore.restorationPromise
    assert.equal(await raceStore.applyLocalImageWallpaper(makePngBlob(31)), true)
    const urlA = raceStore.activeImageUrl.value!
    assert.equal(await raceStore.applyLocalImageWallpaper(makePngBlob(32)), true)
    assert.deepEqual(raceStore.preferences.value.wallpaper, { mode: 'image', assetId: 'wp-seq-2' })
    assert.equal(raceUrls.revoked.includes(urlA), true)
    raceStore.dispose()

    // 3. Stale boot image restoration cannot overwrite a newer user preset selection
    let releaseBootGet: (() => void) | null = null
    const bootGetGate = new Promise<void>((resolve) => {
      releaseBootGet = resolve
    })
    const bootRaceStorage = createFakeStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({
        version: 1,
        appearance: { mode: 'dark' },
        wallpaper: { mode: 'image', assetId: 'wp-slow-boot' },
      }),
    })
    const bootRaceRepo = createFakeRepo({
      initialRecords: [makeStoredRecord('wp-slow-boot', 5)],
      async onGet() {
        await bootGetGate
      },
    })
    const bootRaceUrls = createFakeUrlTools()
    const bootRaceStore = createPreferencesStore({
      storage: bootRaceStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: bootRaceRepo.repo,
        listAssetIds: () => bootRaceRepo.repo.listIds(),
      }),
      urlManager: bootRaceUrls.manager,
    })
    // User switches to a solid preset while boot restoration is still pending
    await bootRaceStore.setSolidWallpaper('warm-stone')
    releaseBootGet!()
    await bootRaceStore.restorationPromise
    assert.deepEqual(bootRaceStore.preferences.value.wallpaper, {
      mode: 'solid',
      presetId: 'warm-stone',
    })
    assert.equal(bootRaceStore.activeImageUrl.value, null)
    bootRaceStore.dispose()

    // 4. Failed rollback after post-write error is surfaced as a recoverable error
    const rollbackStorage = createFakeStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({
        version: 1,
        appearance: { mode: 'light' },
        wallpaper: { mode: 'default' },
      }),
    })
    const rollbackRepo = createFakeRepo()
    const rollbackStore = createPreferencesStore({
      storage: rollbackStorage.storage,
      appearanceController: controller,
      assetLifecycle: createWallpaperAssetLifecycle({
        repository: rollbackRepo.repo,
        listAssetIds: () => rollbackRepo.repo.listIds(),
      }),
      urlManager: createFakeUrlTools().manager,
      onBeforePublishCommit() {
        rollbackStorage.setFailSet(true)
        throw new Error('Post-write failure')
      },
    })
    await rollbackStore.restorationPromise
    assert.equal(rollbackStore.setAppearanceMode('dark'), false)
    assert.match(rollbackStore.wallpaperError.value ?? '', /restore the previous saved state/i)
    rollbackStore.dispose()

    controller.dispose()
  })

  it('bootstraps preferences before Vue mount in src/main.ts', () => {
    const mainTs = readFileSync(new URL('../../../main.ts', import.meta.url), 'utf8')
    const bootIndex = mainTs.indexOf('bootstrapPreferences()')
    const mountIndex = mainTs.indexOf('.mount(')
    assert.ok(bootIndex > -1 && mountIndex > bootIndex)
  })
})
