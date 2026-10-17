import { createImage, type RgbaImage } from './png.ts'

export interface DiffOptions {
  /** Largest per-channel difference (0-255) still counted as the same pixel. */
  threshold?: number
}

export interface DiffResult {
  /** Percent of canvas pixels that differ. Pixels outside either image count as differing. */
  score: number
  /** Mean per-channel difference over the canvas, in percent of full scale. */
  meanAbs: number
  sizeMismatch: boolean
  heat: RgbaImage
}

const GAP = 16
const GAP_COLOR: [number, number, number, number] = [128, 128, 128, 255]

function pixelAt(image: RgbaImage, x: number, y: number): number {
  return (y * image.width + x) * 4
}

function inside(image: RgbaImage, x: number, y: number): boolean {
  return x < image.width && y < image.height
}

/** Compares two images on the union of their sizes and draws a heat map of the differences. */
export function diffImages(design: RgbaImage, actual: RgbaImage, options: DiffOptions = {}): DiffResult {
  const threshold = options.threshold ?? 24
  const width = Math.max(design.width, actual.width)
  const height = Math.max(design.height, actual.height)
  const heat = createImage(width, height)
  let differing = 0
  let channelSum = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const out = pixelAt(heat, x, y)
      if (!inside(design, x, y) || !inside(actual, x, y)) {
        differing++
        channelSum += 255
        heat.data.set([255, 0, 255, 255], out)
        continue
      }
      const a = pixelAt(design, x, y)
      const b = pixelAt(actual, x, y)
      const d0 = Math.abs(design.data[a]! - actual.data[b]!)
      const d1 = Math.abs(design.data[a + 1]! - actual.data[b + 1]!)
      const d2 = Math.abs(design.data[a + 2]! - actual.data[b + 2]!)
      channelSum += d0 + d1 + d2
      const worst = Math.max(d0, d1, d2)
      if (worst > threshold) {
        differing++
        heat.data.set([255, 255 - worst, 0, 255], out)
      } else {
        const lum = Math.round(design.data[a]! * 0.2126 + design.data[a + 1]! * 0.7152 + design.data[a + 2]! * 0.0722)
        const faded = Math.round(lum * 0.25 + 191)
        heat.data.set([faded, faded, faded, 255], out)
      }
    }
  }
  const total = width * height
  return {
    score: total === 0 ? 0 : (differing / total) * 100,
    meanAbs: total === 0 ? 0 : (channelSum / (total * 3)) / 255 * 100,
    sizeMismatch: design.width !== actual.width || design.height !== actual.height,
    heat,
  }
}

/** Places `left` and `right` next to each other on a grey strip. */
export function sideBySide(left: RgbaImage, right: RgbaImage): RgbaImage {
  const height = Math.max(left.height, right.height)
  const width = left.width + GAP + right.width
  const out = createImage(width, height, GAP_COLOR)
  copyInto(out, left, 0)
  copyInto(out, right, left.width + GAP)
  return out
}

function copyInto(target: RgbaImage, source: RgbaImage, offsetX: number): void {
  for (let y = 0; y < source.height; y++) {
    const from = y * source.width * 4
    const to = (y * target.width + offsetX) * 4
    target.data.set(source.data.subarray(from, from + source.width * 4), to)
  }
}
