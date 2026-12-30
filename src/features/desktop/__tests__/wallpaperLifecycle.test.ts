import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type {
  WallpaperAssetId,
  WallpaperAssetRecord,
  WallpaperAssetRepository,
} from '../preferences/types.ts'
import { createWallpaperAssetLifecycle } from '../wallpaper/wallpaperAssetLifecycle.ts'
import { createWallpaperUrlManager } from '../wallpaper/wallpaperUrlManager.ts'
import { WallpaperOperationError } from '../wallpaper/validateWallpaper.ts'

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
const SVG_BYTES = new TextEncoder().encode('<svg></svg>')

function createMemoryRepository(options?: { available?: boolean; failPut?: boolean }) {
  const data = new Map<WallpaperAssetId, WallpaperAssetRecord>()
  let putCalls = 0
  let deleteCalls = 0
  const available = options?.available ?? true
  const failPut = options?.failPut ?? false

  const repository: WallpaperAssetRepository = {
    isAvailable: () => available,
    async get(assetId) {
      return data.get(assetId) ?? null
    },
    async put(record) {
      putCalls += 1
      if (failPut) {
        throw new WallpaperOperationError('write-failed', 'Simulated write failure.')
      }
      data.set(record.metadata.id, record)
    },
    async delete(assetId) {
      deleteCalls += 1
      data.delete(assetId)
    },
  }

  return {
    repository,
    data,
    getPutCalls: () => putCalls,
    getDeleteCalls: () => deleteCalls,
  }
}

describe('Wallpaper Asset Lifecycle', () => {
  it('validates before persistence so invalid files are never written to storage', async () => {
    const mem = createMemoryRepository()
    const lifecycle = createWallpaperAssetLifecycle({
      repository: mem.repository,
      decodeDimensions: async () => ({ width: 1920, height: 1080 }),
    })

    const bad = await lifecycle.importAsset(new Blob([SVG_BYTES], { type: 'image/svg+xml' }))
    assert.equal(bad.ok, false)
    if (!bad.ok) assert.equal(bad.error.code, 'unsupported-format')
    assert.equal(mem.getPutCalls(), 0)
    assert.equal(mem.data.size, 0)
  })

  it('imports valid assets, preserves stable asset IDs on load, and reports missing assets cleanly', async () => {
    const mem = createMemoryRepository()
    const lifecycle = createWallpaperAssetLifecycle({
      repository: mem.repository,
      decodeDimensions: async () => ({ width: 2560, height: 1440 }),
      generateAssetId: () => 'wp-stable-01',
      now: () => 1700000000000,
    })

    const blob = new Blob([PNG_BYTES], { type: 'image/png' })
    const imported = await lifecycle.importAsset(blob)
    assert.equal(imported.ok, true)
    if (imported.ok) {
      assert.equal(imported.assetId, 'wp-stable-01')
      assert.equal(imported.metadata.width, 2560)
      assert.equal(imported.metadata.height, 1440)
    }

    const loaded = await lifecycle.loadAsset('wp-stable-01')
    assert.equal(loaded.ok, true)
    if (loaded.ok) {
      assert.equal(loaded.record.metadata.id, 'wp-stable-01')
      assert.equal(loaded.record.blob, blob)
    }

    const missing = await lifecycle.loadAsset('wp-missing-99')
    assert.equal(missing.ok, false)
    if (!missing.ok) assert.equal(missing.error.code, 'not-found')

    const deleted = await lifecycle.deleteAsset('wp-stable-01')
    assert.equal(deleted.ok, true)
    assert.equal(mem.getDeleteCalls(), 1)

    const afterDelete = await lifecycle.loadAsset('wp-stable-01')
    assert.equal(afterDelete.ok, false)
    if (!afterDelete.ok) assert.equal(afterDelete.error.code, 'not-found')
  })

  it('never returns a successful asset ID when storage write fails or storage is unavailable', async () => {
    const failing = createMemoryRepository({ failPut: true })
    const lifecycleFail = createWallpaperAssetLifecycle({
      repository: failing.repository,
      decodeDimensions: async () => ({ width: 1280, height: 720 }),
      generateAssetId: () => 'wp-should-not-succeed',
    })

    const writeErr = await lifecycleFail.importAsset(new Blob([PNG_BYTES], { type: 'image/png' }))
    assert.equal(writeErr.ok, false)
    if (!writeErr.ok) assert.equal(writeErr.error.code, 'write-failed')
    assert.equal(failing.data.size, 0)

    const unavailable = createMemoryRepository({ available: false })
    const lifecycleUnavail = createWallpaperAssetLifecycle({
      repository: unavailable.repository,
      decodeDimensions: async () => ({ width: 1280, height: 720 }),
    })

    const unavailErr = await lifecycleUnavail.importAsset(
      new Blob([PNG_BYTES], { type: 'image/png' }),
    )
    assert.equal(unavailErr.ok, false)
    if (!unavailErr.ok) assert.equal(unavailErr.error.code, 'storage-unavailable')
  })

  it('safe replacement preserves previous active asset on write, retrieval, or preference failure and cleans up only after commit', async () => {
    const events: string[] = []
    const mem = createMemoryRepository()
    let failNextPut = false
    let failNextGet = false
    let failNextDelete = false

    const instrumentedRepo: WallpaperAssetRepository = {
      isAvailable: () => true,
      async get(id) {
        events.push(`get:${id}`)
        if (failNextGet) {
          failNextGet = false
          return null
        }
        return mem.repository.get(id)
      },
      async put(record) {
        events.push(`put:${record.metadata.id}`)
        if (failNextPut) {
          failNextPut = false
          throw new WallpaperOperationError('write-failed', 'Simulated write failure.')
        }
        return mem.repository.put(record)
      },
      async delete(id) {
        events.push(`delete:${id}`)
        if (failNextDelete) {
          failNextDelete = false
          throw new WallpaperOperationError('delete-failed', 'Simulated delete failure.')
        }
        return mem.repository.delete(id)
      },
    }

    let idSeq = 0
    const lifecycle = createWallpaperAssetLifecycle({
      repository: instrumentedRepo,
      listAssetIds: async () => Array.from(mem.data.keys()),
      decodeDimensions: async () => ({ width: 1920, height: 1080 }),
      generateAssetId: () => `wp-v${++idSeq}`,
    })

    const blob = new Blob([PNG_BYTES], { type: 'image/png' })
    const initial = await lifecycle.importAsset(blob)
    assert.equal(initial.ok, true)
    let activeAssetId: WallpaperAssetId | null = initial.ok ? initial.assetId : null
    assert.equal(activeAssetId, 'wp-v1')

    // 1. Failed write preserves previous active asset
    failNextPut = true
    const writeFailed = await lifecycle.replaceAsset(blob, {
      previousAssetId: activeAssetId,
      commitPreference: () => {
        events.push('commit:should-not-run')
        return true
      },
    })
    assert.equal(writeFailed.ok, false)
    assert.equal(activeAssetId, 'wp-v1')
    assert.equal(mem.data.has('wp-v1'), true)

    // 2. Failed retrieval verification rolls back new asset and preserves previous asset
    failNextGet = true
    const verifyFailed = await lifecycle.replaceAsset(blob, {
      previousAssetId: activeAssetId,
      commitPreference: () => {
        events.push('commit:should-not-run')
        return true
      },
    })
    assert.equal(verifyFailed.ok, false)
    assert.equal(mem.data.has('wp-v1'), true)
    assert.equal(mem.data.has('wp-v3'), false)

    // 3. Failed preference transition rolls back new asset and preserves previous asset
    const prefFailed = await lifecycle.replaceAsset(blob, {
      previousAssetId: activeAssetId,
      commitPreference: () => false,
    })
    assert.equal(prefFailed.ok, false)
    assert.equal(activeAssetId, 'wp-v1')
    assert.equal(mem.data.has('wp-v1'), true)
    assert.equal(mem.data.has('wp-v4'), false)

    // 4. Successful replacement runs put -> get (verify) -> commitPreference -> delete(previous)
    events.length = 0
    const replaced = await lifecycle.replaceAsset(blob, {
      previousAssetId: activeAssetId,
      commitPreference: (nextId) => {
        events.push(`commit:${nextId}`)
        activeAssetId = nextId
        return true
      },
    })
    assert.equal(replaced.ok, true)
    if (replaced.ok) {
      assert.equal(replaced.assetId, 'wp-v5')
      assert.equal(replaced.previousDeleted, true)
    }
    assert.deepEqual(events, ['put:wp-v5', 'get:wp-v5', 'commit:wp-v5', 'delete:wp-v1'])
    assert.equal(mem.data.has('wp-v1'), false)
    assert.equal(mem.data.has('wp-v5'), true)

    // 5. Active asset cannot be deleted prematurely if preference clear fails
    const blockedRemove = await lifecycle.removeActiveAsset('wp-v5', {
      getActiveAssetId: () => activeAssetId,
      clearPreference: () => false,
    })
    assert.equal(blockedRemove.ok, false)
    assert.equal(blockedRemove.preferenceCleared, false)
    assert.equal(mem.data.has('wp-v5'), true)
    assert.equal(activeAssetId, 'wp-v5')

    // 6. Failed storage deletion after preference clear keeps preference metadata consistent
    failNextDelete = true
    const deleteErr = await lifecycle.removeActiveAsset('wp-v5', {
      getActiveAssetId: () => activeAssetId,
      clearPreference: () => {
        activeAssetId = null
        return true
      },
    })
    assert.equal(deleteErr.ok, false)
    assert.equal(deleteErr.preferenceCleared, true)
    assert.equal(activeAssetId, null)
    if (!deleteErr.ok) assert.equal(deleteErr.error.code, 'delete-failed')

    // 7. Orphan cleanup deletes unreferenced assets and never deletes the referenced active asset
    const keep = await lifecycle.importAsset(blob)
    assert.equal(keep.ok, true)
    activeAssetId = keep.ok ? keep.assetId : null // wp-v6; wp-v5 is now orphaned
    assert.equal(mem.data.has('wp-v5'), true)
    assert.equal(mem.data.has('wp-v6'), true)

    const cleanup = await lifecycle.cleanupOrphanedAssets(activeAssetId)
    assert.deepEqual(cleanup.deletedIds, ['wp-v5'])
    assert.deepEqual(cleanup.failedIds, [])
    assert.equal(mem.data.has('wp-v5'), false)
    assert.equal(mem.data.has('wp-v6'), true)
  })
})

describe('Wallpaper Object URL Manager', () => {
  it('creates, reuses, revokes, retains only active, and disposes idempotently without leaking', () => {
    let seq = 0
    const created: string[] = []
    const revoked: string[] = []

    const manager = createWallpaperUrlManager({
      createObjectURL: () => {
        seq += 1
        const url = `blob:http://localhost:3000/mock-${seq}`
        created.push(url)
        return url
      },
      revokeObjectURL: (url) => {
        revoked.push(url)
      },
    })

    const blobA = new Blob([PNG_BYTES], { type: 'image/png' })
    const blobB = new Blob([PNG_BYTES], { type: 'image/png' })

    // Create and reuse for same asset + blob
    const first = manager.acquire('wp-a', blobA)
    const reused = manager.acquire('wp-a', blobA)
    assert.equal(first.ok, true)
    assert.equal(reused.ok, true)
    if (first.ok && reused.ok) {
      assert.equal(first.objectUrl, reused.objectUrl)
    }
    assert.equal(created.length, 1)
    assert.equal(manager.get('wp-a'), 'blob:http://localhost:3000/mock-1')

    // Second asset
    const second = manager.acquire('wp-b', blobB)
    assert.equal(second.ok, true)
    assert.equal(manager.size(), 2)

    // retainOnly revokes inactive URLs
    manager.retainOnly('wp-b')
    assert.equal(manager.size(), 1)
    assert.equal(manager.get('wp-a'), null)
    assert.deepEqual(revoked, ['blob:http://localhost:3000/mock-1'])

    // Explicit revoke
    manager.revoke('wp-b')
    assert.equal(manager.size(), 0)
    assert.deepEqual(revoked, [
      'blob:http://localhost:3000/mock-1',
      'blob:http://localhost:3000/mock-2',
    ])

    // Multi-asset cleanup on idempotent dispose
    manager.acquire('wp-c', blobA)
    manager.acquire('wp-d', blobB)
    assert.equal(manager.size(), 2)

    manager.dispose()
    manager.dispose()
    assert.equal(manager.size(), 0)
    assert.equal(revoked.length, 4)

    // Post-dispose acquire fails safely
    const postDispose = manager.acquire('wp-e', blobA)
    assert.equal(postDispose.ok, false)
    if (!postDispose.ok) assert.equal(postDispose.error.code, 'disposed')
  })

  it('handles failed URL creation, non-blob URLs, and invalid asset IDs safely', () => {
    const throwingManager = createWallpaperUrlManager({
      createObjectURL: () => {
        throw new Error('URL creation failed')
      },
      revokeObjectURL: () => {},
    })

    const blob = new Blob([PNG_BYTES], { type: 'image/png' })
    const failed = throwingManager.acquire('wp-1', blob)
    assert.equal(failed.ok, false)
    if (!failed.ok) assert.equal(failed.error.code, 'object-url-failed')

    const remoteRejectManager = createWallpaperUrlManager({
      createObjectURL: () => 'https://example.com/not-a-blob.png',
      revokeObjectURL: () => {},
    })
    const remoteRejected = remoteRejectManager.acquire('wp-2', blob)
    assert.equal(remoteRejected.ok, false)
    if (!remoteRejected.ok) assert.equal(remoteRejected.error.code, 'object-url-failed')

    const invalidId = throwingManager.acquire('blob:https://bad', blob)
    assert.equal(invalidId.ok, false)
    if (!invalidId.ok) assert.equal(invalidId.error.code, 'invalid-asset')
  })
})
