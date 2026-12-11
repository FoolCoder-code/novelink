// Canvas drawing for the three background modes. Each draws in ink; the layer's CSS sets the opacity.
// Ported from the throwaway demo (internal/design/demos/v1/demo.js).

export const FRAME_MS = { grain: 125, contour: 33, marble: 40 } as const

const BAYER_8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
]

/** Alpha of a dither dot at density 100. */
const GRAIN_ALPHA = 0.36

export function inkColor(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#20201e'
}

// Soft density, dense in two opposite corners and empty in the middle.
function grainField(nx: number, ny: number, t: number): number {
  const a = Math.hypot(nx - 1.05 - 0.05 * Math.sin(t * 0.21), ny + 0.05 + 0.04 * Math.cos(t * 0.17))
  const b = Math.hypot(nx + 0.05 + 0.05 * Math.cos(t * 0.19), ny - 1.05 - 0.04 * Math.sin(t * 0.15))
  const d = Math.max(0, 1 - Math.min(a, b) / 0.8)
  const wobble = 0.12 * Math.sin(nx * 9 + ny * 5 + t * 0.5) + 0.08 * Math.sin(ny * 17 - nx * 3 - t * 0.35)
  return Math.max(0, Math.min(1, d * d * 1.5 + wobble * d))
}

/** Ordered (Bayer 8x8) dither. `px` is the dot size, `density` 0..100. */
export function drawGrain(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, px: number, density: number, t: number) {
  const w = (canvas.width = canvas.clientWidth || innerWidth)
  const h = (canvas.height = canvas.clientHeight || innerHeight)
  ctx.clearRect(0, 0, w, h)
  if (density <= 0) return
  ctx.fillStyle = inkColor()
  ctx.globalAlpha = (density / 100) * GRAIN_ALPHA
  for (let y = 0; y < h; y += px) {
    for (let x = 0; x < w; x += px) {
      const threshold = (BAYER_8[((y / px) & 7) * 8 + ((x / px) & 7)]! + 0.5) / 64
      if (grainField(x / w, y / h, t) > threshold) ctx.fillRect(x, y, px, px)
    }
  }
}

const CELL = 12
const CONTOUR_STEP = 0.12

function height(x: number, y: number, t: number): number {
  const bump = (cx: number, cy: number, s: number, a: number) => a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s))
  return (
    bump(1 + 0.05 * Math.sin(t * 0.21), 0.05 + 0.05 * Math.cos(t * 0.17), 0.42, 1) +
    bump(-0.05 * Math.cos(t * 0.19), 1 + 0.04 * Math.sin(t * 0.15), 0.5, 1) +
    bump(0.55 + 0.12 * Math.sin(t * 0.13), 0.6 + 0.1 * Math.cos(t * 0.11), 0.2, 0.35) +
    bump(0.2 + 0.06 * Math.cos(t * 0.23), 0.25 + 0.06 * Math.sin(t * 0.2), 0.16, 0.3) +
    0.05 * Math.sin(x * 6 + y * 4 + t * 0.4)
  )
}

/** Marching squares on a moving height field. Every 4th line is heavier. */
export function drawContour(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, t: number) {
  const w = canvas.clientWidth || innerWidth
  const h = canvas.clientHeight || innerHeight
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  } else {
    ctx.clearRect(0, 0, w, h)
  }
  const nx = Math.ceil(w / CELL) + 1
  const ny = Math.ceil(h / CELL) + 1
  const field = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) field[j * nx + i] = height((i * CELL) / w, (j * CELL) / h, t)
  const thin = new Path2D()
  const heavy = new Path2D()
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = field[j * nx + i]!
      const b = field[j * nx + i + 1]!
      const d = field[(j + 1) * nx + i]!
      const e = field[(j + 1) * nx + i + 1]!
      const X = i * CELL
      const Y = j * CELL
      const top = Math.floor(Math.max(a, b, d, e) / CONTOUR_STEP)
      for (let k = Math.max(1, Math.ceil(Math.min(a, b, d, e) / CONTOUR_STEP)); k <= top; k++) {
        const level = k * CONTOUR_STEP
        const path = k % 4 === 0 ? heavy : thin
        const p: number[] = []
        if (a < level !== b < level) p.push(X + (CELL * (level - a)) / (b - a), Y)
        if (b < level !== e < level) p.push(X + CELL, Y + (CELL * (level - b)) / (e - b))
        if (d < level !== e < level) p.push(X + (CELL * (level - d)) / (e - d), Y + CELL)
        if (a < level !== d < level) p.push(X, Y + (CELL * (level - a)) / (d - a))
        for (let s = 0; s + 3 < p.length; s += 4) {
          path.moveTo(p[s]!, p[s + 1]!)
          path.lineTo(p[s + 2]!, p[s + 3]!)
        }
      }
    }
  }
  ctx.strokeStyle = inkColor()
  ctx.lineWidth = 0.9
  ctx.stroke(thin)
  ctx.lineWidth = 1.6
  ctx.stroke(heavy)
}

export const MARBLE_SIZE = { w: 200, h: 125 } as const

function hash(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function valueNoise(x: number, y: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const a = hash(xi, yi)
  const b = hash(xi + 1, yi)
  const c = hash(xi, yi + 1)
  const d = hash(xi + 1, yi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

function fbm(x: number, y: number): number {
  let sum = 0
  let amp = 0.5
  for (let o = 0; o < 4; o++) {
    sum += amp * valueNoise(x, y)
    x = x * 2 + 17
    y = y * 2 + 3
    amp *= 0.5
  }
  return sum
}

function rgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})/i.exec(hex)
  const n = m ? parseInt(m[1]!, 16) : 0x20201e
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** A soft marbled sheet at low resolution, scaled up by CSS. `contrast` 0..100 stretches light against dark. */
export function drawMarble(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, contrast: number, t: number) {
  const { w, h } = MARBLE_SIZE
  canvas.width = w
  canvas.height = h
  const image = ctx.createImageData(w, h)
  const data = image.data
  const [r, g, b] = rgb(inkColor())
  const gain = 1 + (contrast / 100) * 9
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x / w) * 2.2
      const ny = (y / h) * 1.4
      const wx = fbm(nx + t * 0.04, ny)
      const wy = fbm(nx + 5.2, ny + 1.3 - t * 0.03)
      const n = fbm(nx + 2 * wx, ny + 2 * wy)
      const v = Math.max(0, Math.min(1, 0.5 + (n - 0.5) * gain))
      const o = (y * w + x) * 4
      data[o] = r
      data[o + 1] = g
      data[o + 2] = b
      data[o + 3] = v * v * (3 - 2 * v) * 255
    }
  }
  ctx.putImageData(image, 0, 0)
}
