/** Barnes-Hut quadtree in flat arrays. Cells far enough away act as one point at their centre of mass. */

const MAX_DEPTH = 24
/** A cell opens to four, so a depth-first walk keeps at most three siblings waiting on each level. */
const STACK = 3 * MAX_DEPTH + 4

export interface RepelOptions {
  /** Speed that one body gives another is `strength / distance`. */
  strength: number
  /** Below this distance the push grows no further. */
  minDistance: number
  /** Opening angle. Smaller is more exact and slower. */
  theta: number
}

export class Quadtree {
  private cells = 0
  private size = new Float64Array(0)
  private mass = new Float64Array(0)
  private sumX = new Float64Array(0)
  private sumY = new Float64Array(0)
  /** The only body of a leaf, or -1. */
  private body = new Int32Array(0)
  /** Index of the first of four children, or 0. */
  private kids = new Int32Array(0)
  private readonly stack = new Int32Array(STACK)
  private readonly xs: Float64Array
  private readonly ys: Float64Array

  /** Reads the positions anew at every `build`. */
  constructor(xs: Float64Array, ys: Float64Array) {
    this.xs = xs
    this.ys = ys
  }

  build() {
    const { xs, ys } = this
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (let i = 0; i < xs.length; i++) {
      minX = Math.min(minX, xs[i])
      minY = Math.min(minY, ys[i])
      maxX = Math.max(maxX, xs[i])
      maxY = Math.max(maxY, ys[i])
    }
    this.cells = 0
    this.reserve(4 * xs.length + 1)
    this.open(Math.max(maxX - minX, maxY - minY, 1))
    for (let i = 0; i < xs.length; i++) this.insert(i, minX, minY)
  }

  /** Adds to `vxs` and `vys` the push that body `i` gets from all the others. */
  repel(i: number, { strength, minDistance, theta }: RepelOptions, vxs: Float64Array, vys: Float64Array) {
    const { size, mass, sumX, sumY, body, kids, stack } = this
    const x = this.xs[i]
    const y = this.ys[i]
    const near2 = minDistance * minDistance
    const theta2 = theta * theta
    let vx = 0
    let vy = 0
    let top = 0
    stack[top++] = 0
    while (top > 0) {
      const cell = stack[--top]
      const m = mass[cell]
      if (m === 0 || body[cell] === i) continue
      const dx = x - sumX[cell] / m
      const dy = y - sumY[cell] / m
      let d2 = dx * dx + dy * dy
      if (kids[cell] !== 0 && size[cell] * size[cell] >= theta2 * d2) {
        for (let k = 0; k < 4; k++) stack[top++] = kids[cell] + k
        continue
      }
      if (d2 === 0) continue
      if (d2 < near2) d2 = Math.sqrt(near2 * d2)
      vx += (dx * strength * m) / d2
      vy += (dy * strength * m) / d2
    }
    vxs[i] += vx
    vys[i] += vy
  }

  private insert(i: number, left: number, top: number) {
    const x = this.xs[i]
    const y = this.ys[i]
    let cell = 0
    for (let depth = 0; ; depth++) {
      this.mass[cell]++
      this.sumX[cell] += x
      this.sumY[cell] += y
      if (this.mass[cell] === 1) {
        this.body[cell] = i
        return
      }
      const half = this.size[cell] / 2
      if (this.kids[cell] === 0) {
        // Bodies in the same spot share the last leaf.
        if (depth >= MAX_DEPTH) {
          this.body[cell] = -1
          return
        }
        this.split(cell, left + half, top + half, half)
      }
      const east = x >= left + half
      const south = y >= top + half
      cell = this.kids[cell] + (east ? 1 : 0) + (south ? 2 : 0)
      if (east) left += half
      if (south) top += half
    }
  }

  /** Hands the body of a leaf down to one of four new children. */
  private split(cell: number, midX: number, midY: number, half: number) {
    const first = this.cells
    this.reserve(first + 4)
    for (let k = 0; k < 4; k++) this.open(half)
    this.kids[cell] = first
    const b = this.body[cell]
    this.body[cell] = -1
    const kid = first + (this.xs[b] >= midX ? 1 : 0) + (this.ys[b] >= midY ? 2 : 0)
    this.mass[kid] = 1
    this.sumX[kid] = this.xs[b]
    this.sumY[kid] = this.ys[b]
    this.body[kid] = b
  }

  private open(size: number) {
    const cell = this.cells++
    this.size[cell] = size
    this.mass[cell] = this.sumX[cell] = this.sumY[cell] = 0
    this.body[cell] = -1
    this.kids[cell] = 0
  }

  private reserve(cells: number) {
    if (cells <= this.size.length) return
    const room = Math.max(cells, 2 * this.size.length)
    const grow = <T extends Float64Array | Int32Array>(old: T, next: T): T => {
      next.set(old)
      return next
    }
    this.size = grow(this.size, new Float64Array(room))
    this.mass = grow(this.mass, new Float64Array(room))
    this.sumX = grow(this.sumX, new Float64Array(room))
    this.sumY = grow(this.sumY, new Float64Array(room))
    this.body = grow(this.body, new Int32Array(room))
    this.kids = grow(this.kids, new Int32Array(room))
  }
}
