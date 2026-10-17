import { deflateSync, inflateSync } from 'node:zlib'

/** Straight-alpha RGBA, 4 bytes per pixel, row-major. */
export interface RgbaImage {
  width: number
  height: number
  data: Uint8Array
}

const SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 }

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

function unfilter(raw: Uint8Array, width: number, height: number, channels: number): Uint8Array {
  const stride = width * channels
  if (raw.length !== height * (stride + 1)) throw new Error('PNG data length does not match its header')
  const out = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!
    const src = y * (stride + 1) + 1
    const dst = y * stride
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? out[dst + x - channels]! : 0
      const up = y > 0 ? out[dst - stride + x]! : 0
      const upLeft = y > 0 && x >= channels ? out[dst - stride + x - channels]! : 0
      let predictor = 0
      if (filter === 1) predictor = left
      else if (filter === 2) predictor = up
      else if (filter === 3) predictor = (left + up) >> 1
      else if (filter === 4) predictor = paeth(left, up, upLeft)
      else if (filter !== 0) throw new Error(`Unknown PNG filter ${filter}`)
      out[dst + x] = (raw[src + x]! + predictor) & 0xff
    }
  }
  return out
}

function toRgba(pixels: Uint8Array, width: number, height: number, colorType: number): Uint8Array {
  const channels = CHANNELS[colorType]!
  const out = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const s = i * channels
    const d = i * 4
    if (colorType === 0 || colorType === 4) {
      out.fill(pixels[s]!, d, d + 3)
      out[d + 3] = colorType === 4 ? pixels[s + 1]! : 255
    } else {
      out[d] = pixels[s]!
      out[d + 1] = pixels[s + 1]!
      out[d + 2] = pixels[s + 2]!
      out[d + 3] = colorType === 6 ? pixels[s + 3]! : 255
    }
  }
  return out
}

function readChunks(bytes: Uint8Array): { type: string; data: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunks: { type: string; data: Uint8Array }[] = []
  let offset = SIGNATURE.length
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset)
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
    chunks.push({ type, data: bytes.subarray(offset + 8, offset + 8 + length) })
    offset += 12 + length
    if (type === 'IEND') break
  }
  return chunks
}

/** Decodes an 8-bit, non-interlaced PNG (gray, gray+alpha, RGB or RGBA) to RGBA. */
export function decodePng(bytes: Uint8Array): RgbaImage {
  if (!SIGNATURE.every((byte, i) => bytes[i] === byte)) throw new Error('Not a PNG file')
  const chunks = readChunks(bytes)
  const header = chunks.find((chunk) => chunk.type === 'IHDR')
  if (!header) throw new Error('PNG has no IHDR chunk')
  const view = new DataView(header.data.buffer, header.data.byteOffset, header.data.byteLength)
  const width = view.getUint32(0)
  const height = view.getUint32(4)
  const bitDepth = header.data[8]
  const colorType = header.data[9]!
  const interlace = header.data[12]
  if (bitDepth !== 8 || interlace !== 0 || !(colorType in CHANNELS)) {
    throw new Error(`Unsupported PNG: depth ${bitDepth}, color type ${colorType}, interlace ${interlace}`)
  }
  const idat = chunks.filter((chunk) => chunk.type === 'IDAT').map((chunk) => chunk.data)
  const compressed = Buffer.concat(idat)
  const raw = new Uint8Array(inflateSync(compressed))
  const pixels = unfilter(raw, width, height, CHANNELS[colorType]!)
  return { width, height, data: toRgba(pixels, width, height, colorType) }
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** Encodes RGBA pixels as an 8-bit RGBA PNG with filter 0 on every row. */
export function encodePng(image: RgbaImage): Uint8Array {
  const { width, height, data } = image
  const stride = width * 4
  const raw = new Uint8Array(height * (stride + 1))
  for (let y = 0; y < height; y++) {
    raw.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8
  header[9] = 6
  const parts = [
    SIGNATURE,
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

export function createImage(width: number, height: number, fill: [number, number, number, number] = [0, 0, 0, 0]): RgbaImage {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set(fill, i)
  return { width, height, data }
}
