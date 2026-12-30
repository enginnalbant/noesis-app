/*
 * NOESIS Desktop — Local Wallpaper Asset Lifecycle Coordinator (Stage 04, Step 05)
 * Coordinates validation, stable asset ID generation, IndexedDB persistence,
 * retrieval, deletion, and safe replacement ordering without touching preferences.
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

export interface WallpaperAssetLifecycleOptions {
  readonly repository: WallpaperAssetRepository
  readonly decodeDimensions?: ImageDimensionDecoder
  readonly generateAssetId?: () => WallpaperAssetId
  readonly now?: () => number
}

export interface WallpaperAssetLifecycle {
  importAsset(blob: Blob): Promise<ImportWallpaperResult>
  loadAsset(assetId: WallpaperAssetId): Promise<LoadWallpaperResult>
  deleteAsset(assetId: WallpaperAssetId): Promise<DeleteWallpaperResult>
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
  const { repository, decodeDimensions } = options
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

  return {
    importAsset,
    loadAsset,
    deleteAsset,
  }
}
