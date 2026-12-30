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
