import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createImage, decodePng, encodePng, type RgbaImage } from './png.ts'

function gradient(width: number, height: number): RgbaImage {
  const image = createImage(width, height)
  for (let i = 0; i < image.data.length; i++) image.data[i] = (i * 37) & 0xff
  return image
}

/** Builds an 8-bit non-interlaced PNG from rows, each `[filterType, filteredBytes]`. */
function pngFromRows(width: number, height: number, colorType: number, rows: [number, number[]][]): Uint8Array {
  const channels = colorType === 6 ? 4 : 3
  const stride = width * channels
  const raw = new Uint8Array(height * (stride + 1))
  rows.forEach(([filter, bytes], y) => {
    raw[y * (stride + 1)] = filter
    raw.set(bytes, y * (stride + 1) + 1)
  })
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8
  header[9] = colorType
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8)
    return out
  }
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', new Uint8Array(deflateSync(raw))),
    chunk('IEND', new Uint8Array(0)),
  ]
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

describe('png codec', () => {
  it('round-trips RGBA pixels', () => {
    const image = gradient(7, 5)
    const decoded = decodePng(encodePng(image))
    expect(decoded.width).toBe(7)
    expect(decoded.height).toBe(5)
    expect(Array.from(decoded.data)).toEqual(Array.from(image.data))
  })

  it('decodes RGB as opaque RGBA', () => {
    const decoded = decodePng(pngFromRows(2, 1, 2, [[0, [10, 20, 30, 40, 50, 60]]]))
    expect(Array.from(decoded.data)).toEqual([10, 20, 30, 255, 40, 50, 60, 255])
  })

  it('reverses the sub and up filters', () => {
    // Row 0 is sub-filtered, row 1 is up-filtered. Decoded pixels: [1..6] and [7..12].
    const decoded = decodePng(
      pngFromRows(2, 2, 2, [
        [1, [1, 2, 3, 3, 3, 3]],
        [2, [6, 6, 6, 6, 6, 6]],
      ]),
    )
    const rgb = Array.from(decoded.data).filter((_, i) => i % 4 !== 3)
    expect(rgb).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })

  it('rejects non-PNG bytes and unsupported depths', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow('Not a PNG')
    const bad = encodePng(gradient(1, 1))
    bad[24] = 16
    expect(() => decodePng(bad)).toThrow(/Unsupported PNG/)
  })
})
