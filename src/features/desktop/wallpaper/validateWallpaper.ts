/*
 * NOESIS Desktop — Local Wallpaper Image Validation (Stage 04, Step 05)
 * Validates raster wallpaper files using declared MIME type, actual file signature
 * (magic bytes), byte-size limits, and decoded image dimensions/pixel bounds.
 */

import {
  SUPPORTED_WALLPAPER_MIME_TYPES,
  type SupportedWallpaperMimeType,
  type WallpaperAssetErrorCode,
} from '../preferences/types.ts'

/**
 * Approved local wallpaper limits (Stage 04, Step 05):
 * - MAX_WALLPAPER_BYTES (15 MiB = 15,728,640 bytes): accommodates high-quality
 *   4K JPEG/WebP/PNG desktop wallpapers without lossy recompression while
 *   keeping IndexedDB writes fast and within conservative browser origin quotas.
 * - MAX_WALLPAPER_DIMENSION (7680 px): supports up to 8K UHD displays and wide
 *   monitors while staying below common GPU max-texture-size limits (8192–16384 px)
 *   and rejecting extreme aspect-ratio strips.
 * - MAX_WALLPAPER_PIXELS (33,177,600 px = 7680 × 4320): decoded RGBA bitmaps
 *   occupy ~4 bytes/pixel in RAM/VRAM (~126.6 MiB at 8K UHD). Capping total
 *   decoded pixels protects against small compressed decompression bombs.
 */
export const MAX_WALLPAPER_BYTES = 15 * 1024 * 1024
export const MAX_WALLPAPER_DIMENSION = 7680
export const MAX_WALLPAPER_PIXELS = 7680 * 4320
export const MIN_WALLPAPER_DIMENSION = 1

const SUPPORTED_MIME_SET: ReadonlySet<string> = new Set(SUPPORTED_WALLPAPER_MIME_TYPES)
const HEADER_INSPECT_BYTES = 12

export interface WallpaperAssetError {
  readonly code: WallpaperAssetErrorCode
  readonly message: string
}

export class WallpaperOperationError extends Error {
  readonly code: WallpaperAssetErrorCode

  constructor(code: WallpaperAssetErrorCode, message: string) {
    super(message)
    this.name = 'WallpaperOperationError'
    this.code = code
  }
}

export interface DecodedImageDimensions {
  readonly width: number
  readonly height: number
}

export type ImageDimensionDecoder = (blob: Blob) => Promise<DecodedImageDimensions>

export type WallpaperValidationResult =
  | {
      readonly ok: true
      readonly mimeType: SupportedWallpaperMimeType
      readonly byteSize: number
      readonly width: number
      readonly height: number
    }
  | {
      readonly ok: false
      readonly error: WallpaperAssetError
    }

export function isSupportedWallpaperMimeType(value: unknown): value is SupportedWallpaperMimeType {
  return typeof value === 'string' && SUPPORTED_MIME_SET.has(value)
}

/**
 * Inspects file magic bytes to identify JPEG, PNG, or WebP without trusting
 * filename extensions or declared MIME types.
 */
export function detectImageMimeFromBytes(bytes: Uint8Array): SupportedWallpaperMimeType | null {
  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }

  // WebP: "RIFF" (0..3) + "WEBP" (8..11)
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }

  return null
}

export async function decodeImageDimensionsInBrowser(blob: Blob): Promise<DecodedImageDimensions> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob)
    try {
      return { width: bitmap.width, height: bitmap.height }
    } finally {
      bitmap.close()
    }
  }

  if (typeof Image !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
    const tempUrl = URL.createObjectURL(blob)
    try {
      return await new Promise<DecodedImageDimensions>((resolve, reject) => {
        const img = new Image()
        img.onload = () => {
          resolve({ width: img.naturalWidth, height: img.naturalHeight })
        }
        img.onerror = () => {
          reject(new Error('Image decode failed'))
        }
        img.src = tempUrl
      })
    } finally {
      URL.revokeObjectURL(tempUrl)
    }
  }

  throw new Error('No image decoder available')
}

export interface ValidateWallpaperOptions {
  readonly decodeDimensions?: ImageDimensionDecoder
}

export async function validateWallpaperBlob(
  blob: Blob,
  options: ValidateWallpaperOptions = {},
): Promise<WallpaperValidationResult> {
  if (!(blob instanceof Blob) || blob.size <= 0) {
    return {
      ok: false,
      error: {
        code: 'empty-file',
        message: 'The selected wallpaper file is empty.',
      },
    }
  }

  if (blob.size > MAX_WALLPAPER_BYTES) {
    return {
      ok: false,
      error: {
        code: 'file-too-large',
        message: 'The selected wallpaper file exceeds the 15 MB size limit.',
      },
    }
  }

  if (!isSupportedWallpaperMimeType(blob.type)) {
    return {
      ok: false,
      error: {
        code: 'unsupported-format',
        message: 'Only JPEG, PNG, and WebP wallpaper images are supported.',
      },
    }
  }

  let headerBytes: Uint8Array
  try {
    const headerBuffer = await blob.slice(0, HEADER_INSPECT_BYTES).arrayBuffer()
    headerBytes = new Uint8Array(headerBuffer)
  } catch {
    return {
      ok: false,
      error: {
        code: 'decode-failed',
        message: 'The selected wallpaper file could not be read.',
      },
    }
  }

  const detectedMime = detectImageMimeFromBytes(headerBytes)
  if (!detectedMime || detectedMime !== blob.type) {
    return {
      ok: false,
      error: {
        code: 'unsupported-format',
        message: 'The file content does not match a supported JPEG, PNG, or WebP image.',
      },
    }
  }

  const decodeDimensions = options.decodeDimensions ?? decodeImageDimensionsInBrowser
  let dimensions: DecodedImageDimensions
  try {
    dimensions = await decodeDimensions(blob)
  } catch {
    return {
      ok: false,
      error: {
        code: 'decode-failed',
        message: 'The selected wallpaper image could not be decoded.',
      },
    }
  }

  const { width, height } = dimensions
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < MIN_WALLPAPER_DIMENSION ||
    height < MIN_WALLPAPER_DIMENSION
  ) {
    return {
      ok: false,
      error: {
        code: 'decode-failed',
        message: 'The selected wallpaper image has invalid dimensions.',
      },
    }
  }

  if (
    width > MAX_WALLPAPER_DIMENSION ||
    height > MAX_WALLPAPER_DIMENSION ||
    width * height > MAX_WALLPAPER_PIXELS
  ) {
    return {
      ok: false,
      error: {
        code: 'dimensions-too-large',
        message: 'The selected wallpaper image exceeds the maximum supported resolution.',
      },
    }
  }

  return {
    ok: true,
    mimeType: detectedMime,
    byteSize: blob.size,
    width,
    height,
  }
}
