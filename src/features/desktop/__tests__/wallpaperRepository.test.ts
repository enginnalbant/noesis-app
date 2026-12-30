import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  WALLPAPER_ASSETS_DB_NAME,
  WALLPAPER_ASSETS_STORE_NAME,
  type WallpaperAssetRecord,
} from '../preferences/types.ts'
import { createIndexedDbWallpaperRepository } from '../wallpaper/wallpaperRepository.ts'
import { WallpaperOperationError } from '../wallpaper/validateWallpaper.ts'

interface MockIdbOptions {
  readonly preExistingStores?: Map<string, Map<string, unknown>>
  readonly failMode?: 'none' | 'open' | 'write' | 'quota' | 'read' | 'delete'
}

function createMockIndexedDB(options: MockIdbOptions = {}) {
  const stores = options.preExistingStores ?? new Map<string, Map<string, unknown>>()
  let openCalls = 0
  let closeCalls = 0
  let failMode = options.failMode ?? 'none'

  function makeDb(): IDBDatabase {
    const db = {
      objectStoreNames: {
        contains: (name: string) => stores.has(name),
      },
      createObjectStore(name: string) {
        if (!stores.has(name)) {
          stores.set(name, new Map<string, unknown>())
        }
        return {} as IDBObjectStore
      },
      close() {
        closeCalls += 1
      },
      transaction(storeName: string) {
        const data = stores.get(storeName)
        if (!data) {
          throw new Error(`Object store "${storeName}" not found`)
        }
        const tx: Record<string, unknown> = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore() {
            return {
              get(key: string) {
                const req: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                }
                queueMicrotask(() => {
                  if (failMode === 'read') {
                    req.error = new Error('read failed')
                    ;(req.onerror as (() => void) | null)?.()
                    return
                  }
                  req.result = data.get(key)
                  ;(req.onsuccess as (() => void) | null)?.()
                  ;(tx.oncomplete as (() => void) | null)?.()
                })
                return req
              },
              put(value: unknown, key: string) {
                const req: Record<string, unknown> = {
                  result: key,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                }
                queueMicrotask(() => {
                  if (failMode === 'quota') {
                    const err = new Error('quota')
                    err.name = 'QuotaExceededError'
                    req.error = err
                    tx.error = err
                    ;(req.onerror as (() => void) | null)?.()
                    return
                  }
                  if (failMode === 'write') {
                    const err = new Error('write failed')
                    req.error = err
                    tx.error = err
                    ;(req.onerror as (() => void) | null)?.()
                    return
                  }
                  data.set(key, value)
                  ;(req.onsuccess as (() => void) | null)?.()
                  ;(tx.oncomplete as (() => void) | null)?.()
                })
                return req
              },
              delete(key: string) {
                const req: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                }
                queueMicrotask(() => {
                  if (failMode === 'delete') {
                    const err = new Error('delete failed')
                    req.error = err
                    tx.error = err
                    ;(req.onerror as (() => void) | null)?.()
                    return
                  }
                  data.delete(key)
                  ;(req.onsuccess as (() => void) | null)?.()
                  ;(tx.oncomplete as (() => void) | null)?.()
                })
                return req
              },
              getAllKeys() {
                const req: Record<string, unknown> = {
                  result: undefined,
                  error: null,
                  onsuccess: null,
                  onerror: null,
                }
                queueMicrotask(() => {
                  if (failMode === 'read') {
                    req.error = new Error('read failed')
                    ;(req.onerror as (() => void) | null)?.()
                    return
                  }
                  req.result = Array.from(data.keys())
                  ;(req.onsuccess as (() => void) | null)?.()
                  ;(tx.oncomplete as (() => void) | null)?.()
                })
                return req
              },
            }
          },
        }
        return tx as unknown as IDBTransaction
      },
    }
    return db as unknown as IDBDatabase
  }

  const factory = {
    open(name: string, _version?: number) {
      assert.equal(name, WALLPAPER_ASSETS_DB_NAME)
      openCalls += 1
      const db = makeDb()
      const req: Record<string, unknown> = {
        result: db,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      }
      queueMicrotask(() => {
        if (failMode === 'open') {
          req.error = new Error('open failed')
          ;(req.onerror as (() => void) | null)?.()
          return
        }
        ;(req.onupgradeneeded as (() => void) | null)?.()
        ;(req.onsuccess as (() => void) | null)?.()
      })
      return req as unknown as IDBOpenDBRequest
    },
  } as unknown as IDBFactory

  return {
    factory,
    stores,
    getOpenCalls: () => openCalls,
    getCloseCalls: () => closeCalls,
    setFailMode: (next: NonNullable<MockIdbOptions['failMode']>) => {
      failMode = next
    },
  }
}

function makeRecord(id = 'wp-test-1'): WallpaperAssetRecord {
  return {
    metadata: {
      id,
      mimeType: 'image/png',
      byteSize: 8,
      width: 1920,
      height: 1080,
      createdAt: 1700000000000,
    },
    blob: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], {
      type: 'image/png',
    }),
  }
}

describe('IndexedDB Wallpaper Asset Repository', () => {
  it('initializes database once, reuses connection, and supports write, read, and delete', async () => {
    const mock = createMockIndexedDB()
    const repo = createIndexedDbWallpaperRepository({ indexedDB: mock.factory })

    assert.equal(repo.isAvailable(), true)
    const record = makeRecord('wp-100')

    await repo.put(record)
    const loaded = await repo.get('wp-100')
    assert.ok(loaded)
    assert.deepEqual(loaded.metadata, record.metadata)
    assert.equal(loaded.blob, record.blob)

    // Connection should be opened once and reused across operations
    assert.equal(mock.getOpenCalls(), 1)
    assert.deepEqual(await repo.listIds(), ['wp-100'])

    await repo.delete('wp-100')
    assert.equal(await repo.get('wp-100'), null)
    assert.deepEqual(await repo.listIds(), [])

    repo.close()
    assert.equal(mock.getCloseCalls(), 1)
  })

  it('returns null for missing assets and preserves existing data during non-destructive upgrades', async () => {
    const existingStore = new Map<string, unknown>()
    const existingRecord = makeRecord('wp-preserved')
    existingStore.set('wp-preserved', existingRecord)

    const preExistingStores = new Map<string, Map<string, unknown>>([
      [WALLPAPER_ASSETS_STORE_NAME, existingStore],
    ])

    const mock = createMockIndexedDB({ preExistingStores })
    const repo = createIndexedDbWallpaperRepository({ indexedDB: mock.factory })

    assert.equal(await repo.get('wp-does-not-exist'), null)
    const preserved = await repo.get('wp-preserved')
    assert.ok(preserved)
    assert.equal(preserved.metadata.id, 'wp-preserved')

    repo.close()
  })

  it('handles unavailable IndexedDB gracefully with typed errors', async () => {
    const repo = createIndexedDbWallpaperRepository({ indexedDB: null })
    assert.equal(repo.isAvailable(), false)

    await assert.rejects(
      () => repo.get('wp-1'),
      (err: unknown) =>
        err instanceof WallpaperOperationError && err.code === 'storage-unavailable',
    )
    await assert.rejects(
      () => repo.put(makeRecord('wp-1')),
      (err: unknown) =>
        err instanceof WallpaperOperationError && err.code === 'storage-unavailable',
    )
  })

  it('maps transaction write, quota, read, and delete failures to typed WallpaperOperationError', async () => {
    const mock = createMockIndexedDB()
    const repo = createIndexedDbWallpaperRepository({ indexedDB: mock.factory })

    mock.setFailMode('quota')
    await assert.rejects(
      () => repo.put(makeRecord('wp-q')),
      (err: unknown) => err instanceof WallpaperOperationError && err.code === 'quota-exceeded',
    )

    mock.setFailMode('write')
    await assert.rejects(
      () => repo.put(makeRecord('wp-w')),
      (err: unknown) => err instanceof WallpaperOperationError && err.code === 'write-failed',
    )

    mock.setFailMode('read')
    await assert.rejects(
      () => repo.get('wp-r'),
      (err: unknown) => err instanceof WallpaperOperationError && err.code === 'read-failed',
    )

    mock.setFailMode('delete')
    await assert.rejects(
      () => repo.delete('wp-d'),
      (err: unknown) => err instanceof WallpaperOperationError && err.code === 'delete-failed',
    )

    repo.close()
  })
})
