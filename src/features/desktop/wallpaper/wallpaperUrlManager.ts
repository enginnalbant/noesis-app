/*
 * NOESIS Desktop — Wallpaper Object URL Manager (Stage 04, Step 05)
 * Manages runtime-only blob: object URLs for validated local wallpaper Blobs.
 * Never persists URLs, never accepts remote URLs, and revokes deterministically.
 */

import type { WallpaperAssetId } from '../preferences/types.ts'
import { isValidWallpaperAssetId } from '../preferences/preferencesModel.ts'

export type WallpaperUrlErrorCode = 'invalid-asset' | 'object-url-failed' | 'disposed'

export interface WallpaperUrlError {
  readonly code: WallpaperUrlErrorCode
  readonly message: string
}

export type AcquireWallpaperUrlResult =
  | { readonly ok: true; readonly objectUrl: string }
  | { readonly ok: false; readonly error: WallpaperUrlError }

export interface WallpaperUrlManagerOptions {
  readonly createObjectURL?: (blob: Blob) => string
  readonly revokeObjectURL?: (url: string) => void
}

export interface WallpaperUrlManager {
  acquire(assetId: WallpaperAssetId, blob: Blob): AcquireWallpaperUrlResult
  get(assetId: WallpaperAssetId): string | null
  revoke(assetId: WallpaperAssetId): void
  retainOnly(activeAssetId: WallpaperAssetId | null): void
  clear(): void
  size(): number
  dispose(): void
}

interface TrackedUrlEntry {
  readonly blob: Blob
  readonly url: string
}

function getDefaultCreateObjectURL(): ((blob: Blob) => string) | null {
  return typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
    ? (blob: Blob) => URL.createObjectURL(blob)
    : null
}

function getDefaultRevokeObjectURL(): ((url: string) => void) | null {
  return typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function'
    ? (url: string) => URL.revokeObjectURL(url)
    : null
}

export function createWallpaperUrlManager(
  options: WallpaperUrlManagerOptions = {},
): WallpaperUrlManager {
  const createUrlFn =
    options.createObjectURL !== undefined ? options.createObjectURL : getDefaultCreateObjectURL()
  const revokeUrlFn =
    options.revokeObjectURL !== undefined ? options.revokeObjectURL : getDefaultRevokeObjectURL()

  const entries = new Map<WallpaperAssetId, TrackedUrlEntry>()
  let disposed = false

  function safeRevoke(url: string): void {
    if (!revokeUrlFn) return
    try {
      revokeUrlFn(url)
    } catch {
      // Revocation failures must not crash cleanup paths.
    }
  }

  function acquire(assetId: WallpaperAssetId, blob: Blob): AcquireWallpaperUrlResult {
    if (disposed) {
      return {
        ok: false,
        error: {
          code: 'disposed',
          message: 'Wallpaper URL manager has been disposed.',
        },
      }
    }

    if (!isValidWallpaperAssetId(assetId) || !(blob instanceof Blob) || blob.size <= 0) {
      return {
        ok: false,
        error: {
          code: 'invalid-asset',
          message: 'Cannot create a wallpaper preview URL for an invalid asset.',
        },
      }
    }

    const existing = entries.get(assetId)
    if (existing) {
      if (existing.blob === blob) {
        return { ok: true, objectUrl: existing.url }
      }
      safeRevoke(existing.url)
      entries.delete(assetId)
    }

    if (!createUrlFn) {
      return {
        ok: false,
        error: {
          code: 'object-url-failed',
          message: 'Object URL creation is unavailable in this environment.',
        },
      }
    }

    try {
      const url = createUrlFn(blob)
      if (typeof url !== 'string' || !url.startsWith('blob:')) {
        return {
          ok: false,
          error: {
            code: 'object-url-failed',
            message: 'Browser returned an invalid wallpaper object URL.',
          },
        }
      }
      entries.set(assetId, { blob, url })
      return { ok: true, objectUrl: url }
    } catch {
      return {
        ok: false,
        error: {
          code: 'object-url-failed',
          message: 'Could not create a local wallpaper object URL.',
        },
      }
    }
  }

  function get(assetId: WallpaperAssetId): string | null {
    return entries.get(assetId)?.url ?? null
  }

  function revoke(assetId: WallpaperAssetId): void {
    const existing = entries.get(assetId)
    if (!existing) return
    entries.delete(assetId)
    safeRevoke(existing.url)
  }

  function retainOnly(activeAssetId: WallpaperAssetId | null): void {
    for (const [id, entry] of Array.from(entries.entries())) {
      if (id !== activeAssetId) {
        entries.delete(id)
        safeRevoke(entry.url)
      }
    }
  }

  function clear(): void {
    for (const entry of entries.values()) {
      safeRevoke(entry.url)
    }
    entries.clear()
  }

  function size(): number {
    return entries.size
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    clear()
  }

  return {
    acquire,
    get,
    revoke,
    retainOnly,
    clear,
    size,
    dispose,
  }
}
