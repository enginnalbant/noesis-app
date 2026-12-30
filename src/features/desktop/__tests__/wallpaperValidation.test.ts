import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  detectImageMimeFromBytes,
  MAX_WALLPAPER_BYTES,
  MAX_WALLPAPER_DIMENSION,
  validateWallpaperBlob,
} from '../wallpaper/validateWallpaper.ts'

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
])
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')

const okDecoder = async () => ({ width: 1920, height: 1080 })

describe('Wallpaper Validation', () => {
  it('detects valid JPEG, PNG, and WebP signatures and rejects non-raster bytes', () => {
    assert.equal(detectImageMimeFromBytes(JPEG_BYTES), 'image/jpeg')
    assert.equal(detectImageMimeFromBytes(PNG_BYTES), 'image/png')
    assert.equal(detectImageMimeFromBytes(WEBP_BYTES), 'image/webp')
    assert.equal(detectImageMimeFromBytes(SVG_BYTES), null)
    assert.equal(detectImageMimeFromBytes(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null) // GIF
  })

  it('accepts valid JPEG, PNG, and WebP blobs with matching signatures', async () => {
    const jpeg = await validateWallpaperBlob(new Blob([JPEG_BYTES], { type: 'image/jpeg' }), {
      decodeDimensions: okDecoder,
    })
    assert.equal(jpeg.ok, true)
    if (jpeg.ok) {
      assert.equal(jpeg.mimeType, 'image/jpeg')
      assert.equal(jpeg.width, 1920)
      assert.equal(jpeg.height, 1080)
    }

    const png = await validateWallpaperBlob(new Blob([PNG_BYTES], { type: 'image/png' }), {
      decodeDimensions: okDecoder,
    })
    assert.equal(png.ok, true)
    if (png.ok) assert.equal(png.mimeType, 'image/png')

    const webp = await validateWallpaperBlob(new Blob([WEBP_BYTES], { type: 'image/webp' }), {
      decodeDimensions: okDecoder,
    })
    assert.equal(webp.ok, true)
    if (webp.ok) assert.equal(webp.mimeType, 'image/webp')
  })

  it('rejects unsupported MIME types (including SVG) and mismatched magic-byte signatures', async () => {
    const svg = await validateWallpaperBlob(new Blob([SVG_BYTES], { type: 'image/svg+xml' }), {
      decodeDimensions: okDecoder,
    })
    assert.equal(svg.ok, false)
    if (!svg.ok) assert.equal(svg.error.code, 'unsupported-format')

    // PNG bytes claiming to be JPEG
    const mismatched = await validateWallpaperBlob(new Blob([PNG_BYTES], { type: 'image/jpeg' }), {
      decodeDimensions: okDecoder,
    })
    assert.equal(mismatched.ok, false)
    if (!mismatched.ok) assert.equal(mismatched.error.code, 'unsupported-format')

    // SVG payload disguised as image/png
    const disguisedSvg = await validateWallpaperBlob(new Blob([SVG_BYTES], { type: 'image/png' }), {
      decodeDimensions: okDecoder,
    })
    assert.equal(disguisedSvg.ok, false)
    if (!disguisedSvg.ok) assert.equal(disguisedSvg.error.code, 'unsupported-format')
  })

  it('rejects empty blobs and enforces exact file-size boundaries', async () => {
    const empty = await validateWallpaperBlob(new Blob([], { type: 'image/png' }), {
      decodeDimensions: okDecoder,
    })
    assert.equal(empty.ok, false)
    if (!empty.ok) assert.equal(empty.error.code, 'empty-file')

    // Exact boundary (MAX_WALLPAPER_BYTES) passes
    const exactLimitBytes = new Uint8Array(MAX_WALLPAPER_BYTES)
    exactLimitBytes.set(PNG_BYTES, 0)
    const atLimit = await validateWallpaperBlob(
      new Blob([exactLimitBytes], { type: 'image/png' }),
      {
        decodeDimensions: okDecoder,
      },
    )
    assert.equal(atLimit.ok, true)

    // 1 byte over limit fails
    const overLimit = await validateWallpaperBlob(
      new Blob([exactLimitBytes, new Uint8Array([0x00])], { type: 'image/png' }),
      { decodeDimensions: okDecoder },
    )
    assert.equal(overLimit.ok, false)
    if (!overLimit.ok) assert.equal(overLimit.error.code, 'file-too-large')
  })

  it('rejects undecodable image data and enforces dimension and pixel boundaries', async () => {
    const blob = new Blob([PNG_BYTES], { type: 'image/png' })

    const decodeErr = await validateWallpaperBlob(blob, {
      decodeDimensions: async () => {
        throw new Error('corrupt stream')
      },
    })
    assert.equal(decodeErr.ok, false)
    if (!decodeErr.ok) assert.equal(decodeErr.error.code, 'decode-failed')

    const zeroDim = await validateWallpaperBlob(blob, {
      decodeDimensions: async () => ({ width: 0, height: 100 }),
    })
    assert.equal(zeroDim.ok, false)
    if (!zeroDim.ok) assert.equal(zeroDim.error.code, 'decode-failed')

    // Exact 8K UHD boundary (7680x4320 = 33,177,600 px) passes
    const exact8k = await validateWallpaperBlob(blob, {
      decodeDimensions: async () => ({ width: MAX_WALLPAPER_DIMENSION, height: 4320 }),
    })
    assert.equal(exact8k.ok, true)

    // Width exceeding MAX_WALLPAPER_DIMENSION fails
    const tooWide = await validateWallpaperBlob(blob, {
      decodeDimensions: async () => ({ width: MAX_WALLPAPER_DIMENSION + 1, height: 1080 }),
    })
    assert.equal(tooWide.ok, false)
    if (!tooWide.ok) assert.equal(tooWide.error.code, 'dimensions-too-large')

    // Within single-axis limit but exceeding total pixel cap (7680x4321) fails
    const tooManyPixels = await validateWallpaperBlob(blob, {
      decodeDimensions: async () => ({ width: 7680, height: 4321 }),
    })
    assert.equal(tooManyPixels.ok, false)
    if (!tooManyPixels.ok) assert.equal(tooManyPixels.error.code, 'dimensions-too-large')
  })
})
