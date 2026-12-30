/*
 * NOESIS Desktop — Local Wallpaper Asset Lifecycle Coordinator (Stage 04, Step 05)
 * Coordinates validation, stable asset ID generation, IndexedDB persistence,
 * retrieval verification, safe replacement ordering, reference-safe deletion,
 * and orphan cleanup without introducing preference persistence (deferred to Step 08).
 */

import type {
  WallpaperAssetId,
  WallpaperAssetMetadata,
  WallpaperAssetRecord,
  WallpaperAssetRepository,
} from '../preferences/types.ts'
import { isValidWallpaperAssetId } from '../preferences/preferencesModel.ts'
import {
  validateWallpaperBlob,
  WallpaperOperationError,
  type ImageDimensionDecoder,
  type WallpaperAssetError,
} from './validateWallpaper.ts'

export type ImportWallpaperResult =
  | {
      readonly ok: true
      readonly assetId: WallpaperAssetId
      readonly metadata: WallpaperAssetMetadata
    }
  | {
      readonly ok: false
      readonly error: WallpaperAssetError
    }

export type LoadWallpaperResult =
  | {
      readonly ok: true
      readonly record: WallpaperAssetRecord
    }
  | {
      readonly ok: false
      readonly error: WallpaperAssetError
    }

export type DeleteWallpaperResult =
  { readonly ok: true } | { readonly ok: false; readonly error: WallpaperAssetError }

export interface ReplaceWallpaperOptions {
  /**
   * Currently active wallpaper asset ID (if any). Only deleted after the new
   * asset is stored, verified readable, and committed to preference state.
   */
  readonly previousAssetId?: WallpaperAssetId | null
  /**
   * Callback supplied by the Step 08 preference store to commit the new assetId.
   * Must return true on success; returning false or throwing aborts replacement
   * and preserves the previous asset.
   */
  readonly commitPreference: (nextAssetId: WallpaperAssetId) => boolean | Promise<boolean>
}

export type ReplaceWallpaperResult =
  | {
      readonly ok: true
      readonly assetId: WallpaperAssetId
      readonly metadata: WallpaperAssetMetadata
      readonly previousDeleted: boolean
      readonly previousCleanupError?: WallpaperAssetError
    }
  | {
      readonly ok: false
      readonly error: WallpaperAssetError
    }

export interface RemoveActiveWallpaperOptions {
  /**
   * Reads the currently referenced wallpaper asset ID from preference state.
   */
  readonly getActiveAssetId: () => WallpaperAssetId | null
  /**
   * Transitions the active wallpaper preference away from the asset (e.g., to
   * default) BEFORE storage deletion. Returning false or throwing retains the asset.
   */
  readonly clearPreference: () => boolean | Promise<boolean>
}

export type RemoveActiveWallpaperResult =
  | {
      readonly ok: true
      readonly preferenceCleared: boolean
    }
  | {
      readonly ok: false
      readonly preferenceCleared: boolean
      readonly error: WallpaperAssetError
    }

export interface OrphanCleanupResult {
  readonly deletedIds: readonly WallpaperAssetId[]
  readonly failedIds: readonly WallpaperAssetId[]
}

export interface WallpaperAssetLifecycleOptions {
  readonly repository: WallpaperAssetRepository
  readonly listAssetIds?: () => Promise<WallpaperAssetId[]>
  readonly decodeDimensions?: ImageDimensionDecoder
  readonly generateAssetId?: () => WallpaperAssetId
  readonly now?: () => number
}

export interface WallpaperAssetLifecycle {
  importAsset(blob: Blob): Promise<ImportWallpaperResult>
  loadAsset(assetId: WallpaperAssetId): Promise<LoadWallpaperResult>
  deleteAsset(assetId: WallpaperAssetId): Promise<DeleteWallpaperResult>
  replaceAsset(blob: Blob, options: ReplaceWallpaperOptions): Promise<ReplaceWallpaperResult>
  removeActiveAsset(
    assetId: WallpaperAssetId,
    options: RemoveActiveWallpaperOptions,
  ): Promise<RemoveActiveWallpaperResult>
  cleanupOrphanedAssets(activeAssetId: WallpaperAssetId | null): Promise<OrphanCleanupResult>
}

let assetCounter = 0

export function generateWallpaperAssetId(): WallpaperAssetId {
  assetCounter += 1
  const randomPart = Math.random().toString(36).slice(2, 10)
  return `wp-${Date.now().toString(36)}-${assetCounter}-${randomPart}`
}

function toAssetError(
  error: unknown,
  fallbackCode: WallpaperAssetError['code'],
  fallbackMessage: string,
): WallpaperAssetError {
  if (error instanceof WallpaperOperationError) {
    return { code: error.code, message: error.message }
  }
  return { code: fallbackCode, message: fallbackMessage }
}

export function createWallpaperAssetLifecycle(
  options: WallpaperAssetLifecycleOptions,
): WallpaperAssetLifecycle {
  const { repository, listAssetIds, decodeDimensions } = options
  const createId = options.generateAssetId ?? generateWallpaperAssetId
  const now = options.now ?? (() => Date.now())

  async function importAsset(blob: Blob): Promise<ImportWallpaperResult> {
    // 1. Always validate before touching storage so invalid files are never written.
    const validation = await validateWallpaperBlob(blob, { decodeDimensions })
    if (!validation.ok) {
      return { ok: false, error: validation.error }
    }

    if (!repository.isAvailable()) {
      return {
        ok: false,
        error: {
          code: 'storage-unavailable',
          message: 'Local wallpaper storage is not available in this browser environment.',
        },
      }
    }

    const assetId = createId()
    if (!isValidWallpaperAssetId(assetId)) {
      return {
        ok: false,
        error: {
          code: 'write-failed',
          message: 'Could not generate a valid identifier for the wallpaper asset.',
        },
      }
    }

    const metadata: WallpaperAssetMetadata = {
      id: assetId,
      mimeType: validation.mimeType,
      byteSize: validation.byteSize,
      width: validation.width,
      height: validation.height,
      createdAt: now(),
    }

    const record: WallpaperAssetRecord = {
      metadata,
      blob,
    }

    try {
      await repository.put(record)
      return { ok: true, assetId, metadata }
    } catch (error) {
      return {
        ok: false,
        error: toAssetError(error, 'write-failed', 'Could not save the wallpaper locally.'),
      }
    }
  }

  async function loadAsset(assetId: WallpaperAssetId): Promise<LoadWallpaperResult> {
    if (!isValidWallpaperAssetId(assetId)) {
      return {
        ok: false,
        error: {
          code: 'not-found',
          message: 'The requested wallpaper asset reference is invalid.',
        },
      }
    }

    if (!repository.isAvailable()) {
      return {
        ok: false,
        error: {
          code: 'storage-unavailable',
          message: 'Local wallpaper storage is not available in this browser environment.',
        },
      }
    }

    try {
      const record = await repository.get(assetId)
      if (!record) {
        return {
          ok: false,
          error: {
            code: 'not-found',
            message: 'The saved wallpaper image could not be found in local storage.',
          },
        }
      }
      return { ok: true, record }
    } catch (error) {
      return {
        ok: false,
        error: toAssetError(error, 'read-failed', 'Could not load the saved wallpaper image.'),
      }
    }
  }

  async function deleteAsset(assetId: WallpaperAssetId): Promise<DeleteWallpaperResult> {
    if (!isValidWallpaperAssetId(assetId)) {
      return { ok: true }
    }

    if (!repository.isAvailable()) {
      return {
        ok: false,
        error: {
          code: 'storage-unavailable',
          message: 'Local wallpaper storage is not available in this browser environment.',
        },
      }
    }

    try {
      await repository.delete(assetId)
      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        error: toAssetError(error, 'delete-failed', 'Could not remove the saved wallpaper image.'),
      }
    }
  }

  /**
   * Safe 5-step asset replacement:
   * 1. Validate new image.
   * 2. Persist new image.
   * 3. Verify new asset can be retrieved.
   * 4. Commit active preference to new asset ID.
   * 5. Delete previous asset ONLY if unreferenced and after step 4 succeeds.
   */
  async function replaceAsset(
    blob: Blob,
    replaceOptions: ReplaceWallpaperOptions,
  ): Promise<ReplaceWallpaperResult> {
    // Steps 1 & 2: Validate and store new asset.
    const imported = await importAsset(blob)
    if (!imported.ok) {
      return imported
    }

    // Step 3: Verify stored asset is retrievable before switching active preference.
    const verified = await loadAsset(imported.assetId)
    if (!verified.ok) {
      await deleteAsset(imported.assetId)
      return { ok: false, error: verified.error }
    }

    // Step 4: Commit preference update; roll back new asset on failure.
    let committed = false
    try {
      committed = Boolean(await replaceOptions.commitPreference(imported.assetId))
    } catch {
      committed = false
    }

    if (!committed) {
      await deleteAsset(imported.assetId)
      return {
        ok: false,
        error: {
          code: 'write-failed',
          message: 'Could not update wallpaper preference. The previous wallpaper was kept.',
        },
      }
    }

    // Step 5: Clean up previous unreferenced asset only after successful commit.
    const prevId = replaceOptions.previousAssetId
    if (!prevId || prevId === imported.assetId || !isValidWallpaperAssetId(prevId)) {
      return {
        ok: true,
        assetId: imported.assetId,
        metadata: imported.metadata,
        previousDeleted: false,
      }
    }

    const cleanup = await deleteAsset(prevId)
    if (!cleanup.ok) {
      return {
        ok: true,
        assetId: imported.assetId,
        metadata: imported.metadata,
        previousDeleted: false,
        previousCleanupError: cleanup.error,
      }
    }

    return {
      ok: true,
      assetId: imported.assetId,
      metadata: imported.metadata,
      previousDeleted: true,
    }
  }

  /**
   * Reference-safe asset deletion:
   * Never deletes an asset while active preferences still reference it.
   * Transitions preference first; retains asset if preference transition fails.
   */
  async function removeActiveAsset(
    assetId: WallpaperAssetId,
    removeOptions: RemoveActiveWallpaperOptions,
  ): Promise<RemoveActiveWallpaperResult> {
    if (!isValidWallpaperAssetId(assetId)) {
      return { ok: true, preferenceCleared: false }
    }

    let preferenceCleared = false
    if (removeOptions.getActiveAssetId() === assetId) {
      let cleared = false
      try {
        cleared = Boolean(await removeOptions.clearPreference())
      } catch {
        cleared = false
      }

      if (!cleared || removeOptions.getActiveAssetId() === assetId) {
        return {
          ok: false,
          preferenceCleared: false,
          error: {
            code: 'delete-failed',
            message: 'Could not clear the active wallpaper preference. The image was retained.',
          },
        }
      }
      preferenceCleared = true
    }

    const deleted = await deleteAsset(assetId)
    if (!deleted.ok) {
      return {
        ok: false,
        preferenceCleared,
        error: deleted.error,
      }
    }

    return { ok: true, preferenceCleared }
  }

  /**
   * Removes stored assets that are not referenced by the active preference.
   */
  async function cleanupOrphanedAssets(
    activeAssetId: WallpaperAssetId | null,
  ): Promise<OrphanCleanupResult> {
    if (!listAssetIds || !repository.isAvailable()) {
      return { deletedIds: [], failedIds: [] }
    }

    let allIds: WallpaperAssetId[]
    try {
      allIds = await listAssetIds()
    } catch {
      return { deletedIds: [], failedIds: [] }
    }

    const deletedIds: WallpaperAssetId[] = []
    const failedIds: WallpaperAssetId[] = []

    for (const id of allIds) {
      if (activeAssetId && id === activeAssetId) {
        continue
      }
      const res = await deleteAsset(id)
      if (res.ok) {
        deletedIds.push(id)
      } else {
        failedIds.push(id)
      }
    }

    return { deletedIds, failedIds }
  }

  return {
    importAsset,
    loadAsset,
    deleteAsset,
    replaceAsset,
    removeActiveAsset,
    cleanupOrphanedAssets,
  }
}
