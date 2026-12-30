/*
 * NOESIS Desktop — IndexedDB Wallpaper Asset Repository (Stage 04, Step 05)
 * Implements WallpaperAssetRepository using IndexedDB for local Blob storage.
 * Database: noesis-desktop-assets | Object store: wallpapers
 */

import {
  WALLPAPER_ASSETS_DB_NAME,
  WALLPAPER_ASSETS_STORE_NAME,
  type WallpaperAssetId,
  type WallpaperAssetRecord,
  type WallpaperAssetRepository,
} from '../preferences/types.ts'
import { isValidWallpaperAssetId } from '../preferences/preferencesModel.ts'
import { isSupportedWallpaperMimeType, WallpaperOperationError } from './validateWallpaper.ts'

export const WALLPAPER_ASSETS_DB_VERSION = 1

export interface IndexedDbWallpaperRepository extends WallpaperAssetRepository {
  listIds(): Promise<WallpaperAssetId[]>
  close(): void
}

export interface WallpaperRepositoryOptions {
  readonly indexedDB?: IDBFactory | null
}

function getDefaultIndexedDB(): IDBFactory | null {
  try {
    return typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB
      ? globalThis.indexedDB
      : null
  } catch {
    return null
  }
}

function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = 'name' in error ? String((error as { name?: unknown }).name) : ''
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
}

function isValidStoredRecord(value: unknown): value is WallpaperAssetRecord {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  if (!(candidate.blob instanceof Blob)) return false
  if (!candidate.metadata || typeof candidate.metadata !== 'object') return false

  const meta = candidate.metadata as Record<string, unknown>
  return (
    isValidWallpaperAssetId(meta.id) &&
    isSupportedWallpaperMimeType(meta.mimeType) &&
    typeof meta.byteSize === 'number' &&
    Number.isFinite(meta.byteSize) &&
    meta.byteSize > 0 &&
    typeof meta.width === 'number' &&
    Number.isInteger(meta.width) &&
    meta.width > 0 &&
    typeof meta.height === 'number' &&
    Number.isInteger(meta.height) &&
    meta.height > 0 &&
    typeof meta.createdAt === 'number' &&
    Number.isFinite(meta.createdAt)
  )
}

export function createIndexedDbWallpaperRepository(
  options: WallpaperRepositoryOptions = {},
): IndexedDbWallpaperRepository {
  const idb = options.indexedDB !== undefined ? options.indexedDB : getDefaultIndexedDB()
  let dbPromise: Promise<IDBDatabase> | null = null
  let openDb: IDBDatabase | null = null

  function isAvailable(): boolean {
    return idb !== null
  }

  function resetConnection(): void {
    dbPromise = null
    openDb = null
  }

  function openDatabase(): Promise<IDBDatabase> {
    if (!idb) {
      return Promise.reject(
        new WallpaperOperationError(
          'storage-unavailable',
          'Local wallpaper storage is not available in this browser environment.',
        ),
      )
    }

    if (dbPromise) {
      return dbPromise
    }

    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest
      try {
        request = idb.open(WALLPAPER_ASSETS_DB_NAME, WALLPAPER_ASSETS_DB_VERSION)
      } catch {
        resetConnection()
        reject(
          new WallpaperOperationError(
            'storage-unavailable',
            'Local wallpaper storage could not be opened.',
          ),
        )
        return
      }

      request.onupgradeneeded = () => {
        const db = request.result
        // Non-destructive upgrade: create store only when absent.
        if (!db.objectStoreNames.contains(WALLPAPER_ASSETS_STORE_NAME)) {
          db.createObjectStore(WALLPAPER_ASSETS_STORE_NAME)
        }
      }

      request.onsuccess = () => {
        const db = request.result
        openDb = db
        db.onclose = () => {
          if (openDb === db) resetConnection()
        }
        db.onversionchange = () => {
          db.close()
          if (openDb === db) resetConnection()
        }
        resolve(db)
      }

      request.onerror = () => {
        resetConnection()
        reject(
          new WallpaperOperationError(
            'storage-unavailable',
            'Local wallpaper storage could not be initialized.',
          ),
        )
      }

      request.onblocked = () => {
        resetConnection()
        reject(
          new WallpaperOperationError(
            'storage-unavailable',
            'Local wallpaper storage is blocked by another open session.',
          ),
        )
      }
    })

    return dbPromise
  }

  async function get(assetId: WallpaperAssetId): Promise<WallpaperAssetRecord | null> {
    if (!isValidWallpaperAssetId(assetId)) {
      return null
    }

    const db = await openDatabase()
    return new Promise<WallpaperAssetRecord | null>((resolve, reject) => {
      try {
        const tx = db.transaction(WALLPAPER_ASSETS_STORE_NAME, 'readonly')
        const store = tx.objectStore(WALLPAPER_ASSETS_STORE_NAME)
        const request = store.get(assetId)

        request.onsuccess = () => {
          const raw = request.result
          if (raw === undefined || raw === null) {
            resolve(null)
            return
          }
          if (!isValidStoredRecord(raw) || raw.metadata.id !== assetId) {
            reject(
              new WallpaperOperationError(
                'read-failed',
                'The stored wallpaper record is invalid or corrupted.',
              ),
            )
            return
          }
          resolve(raw)
        }

        request.onerror = () => {
          reject(new WallpaperOperationError('read-failed', 'Could not read the stored wallpaper.'))
        }

        tx.onabort = () => {
          reject(
            new WallpaperOperationError('read-failed', 'Wallpaper read transaction was aborted.'),
          )
        }
      } catch {
        reject(new WallpaperOperationError('read-failed', 'Could not read the stored wallpaper.'))
      }
    })
  }

  async function put(record: WallpaperAssetRecord): Promise<void> {
    if (!isValidStoredRecord(record)) {
      throw new WallpaperOperationError(
        'write-failed',
        'Cannot store an invalid wallpaper asset record.',
      )
    }

    const db = await openDatabase()
    return new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(WALLPAPER_ASSETS_STORE_NAME, 'readwrite')
        const store = tx.objectStore(WALLPAPER_ASSETS_STORE_NAME)
        const request = store.put(record, record.metadata.id)

        let settled = false
        const fail = (error: unknown) => {
          if (settled) return
          settled = true
          if (isQuotaExceededError(error)) {
            reject(
              new WallpaperOperationError(
                'quota-exceeded',
                'Not enough local browser storage space to save this wallpaper.',
              ),
            )
            return
          }
          reject(
            new WallpaperOperationError('write-failed', 'Could not save the wallpaper locally.'),
          )
        }

        request.onerror = () => fail(request.error)
        tx.onerror = () => fail(tx.error)
        tx.onabort = () => fail(tx.error)
        tx.oncomplete = () => {
          if (settled) return
          settled = true
          resolve()
        }
      } catch (error) {
        if (isQuotaExceededError(error)) {
          reject(
            new WallpaperOperationError(
              'quota-exceeded',
              'Not enough local browser storage space to save this wallpaper.',
            ),
          )
          return
        }
        reject(new WallpaperOperationError('write-failed', 'Could not save the wallpaper locally.'))
      }
    })
  }

  async function remove(assetId: WallpaperAssetId): Promise<void> {
    if (!isValidWallpaperAssetId(assetId)) {
      return
    }

    const db = await openDatabase()
    return new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(WALLPAPER_ASSETS_STORE_NAME, 'readwrite')
        const store = tx.objectStore(WALLPAPER_ASSETS_STORE_NAME)
        const request = store.delete(assetId)

        let settled = false
        const fail = () => {
          if (settled) return
          settled = true
          reject(
            new WallpaperOperationError('delete-failed', 'Could not remove the stored wallpaper.'),
          )
        }

        request.onerror = fail
        tx.onerror = fail
        tx.onabort = fail
        tx.oncomplete = () => {
          if (settled) return
          settled = true
          resolve()
        }
      } catch {
        reject(
          new WallpaperOperationError('delete-failed', 'Could not remove the stored wallpaper.'),
        )
      }
    })
  }

  async function listIds(): Promise<WallpaperAssetId[]> {
    const db = await openDatabase()
    return new Promise<WallpaperAssetId[]>((resolve, reject) => {
      try {
        const tx = db.transaction(WALLPAPER_ASSETS_STORE_NAME, 'readonly')
        const store = tx.objectStore(WALLPAPER_ASSETS_STORE_NAME)
        const request = store.getAllKeys()

        request.onsuccess = () => {
          const keys = Array.isArray(request.result) ? request.result : []
          resolve(keys.filter((key): key is WallpaperAssetId => isValidWallpaperAssetId(key)))
        }

        request.onerror = () => {
          reject(
            new WallpaperOperationError('read-failed', 'Could not list stored wallpaper assets.'),
          )
        }

        tx.onabort = () => {
          reject(
            new WallpaperOperationError(
              'read-failed',
              'Wallpaper listing transaction was aborted.',
            ),
          )
        }
      } catch {
        reject(
          new WallpaperOperationError('read-failed', 'Could not list stored wallpaper assets.'),
        )
      }
    })
  }

  function close(): void {
    if (openDb) {
      openDb.close()
    }
    resetConnection()
  }

  return {
    isAvailable,
    get,
    put,
    delete: remove,
    listIds,
    close,
  }
}
