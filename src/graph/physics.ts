import type { GraphForces } from '@/api/graph'
import { createRng } from './layout'
import { Quadtree, type RepelOptions } from './quadtree'

/**
 * The force model of d3-force, with the forces and default values that Obsidian's graph uses:
 * a pull to the centre, springs along links, repulsion between all nodes, and room around each node.
 */
const ALPHA_MIN = 0.001
/** From full energy to rest in 300 steps: 5 seconds. */
const ALPHA_DECAY = 1 - Math.pow(ALPHA_MIN, 1 / 300)
/** Energy that a change of the graph starts from, and that a drag holds it at. */
export const WARM = 0.3
/** From a drag to rest in 120 steps, for "performance first". */
const QUICK_DECAY = 1 - Math.pow(ALPHA_MIN / WARM, 1 / 120)
/** Share of its speed that a node keeps from step to step. */
const FRICTION = 0.6
/** Nodes keep this far from each other's middle, twice over: room for a name between them. */
export const NODE_ROOM = 60
const COLLIDE_STRENGTH = 0.5
const REPEL_MIN_DISTANCE = 30
const THETA = 0.9
/** It rests early once even its fastest node moves less than this per step (world units). */
const REST_SPEED = 0.02
/** Highest values of the sliders. Older settings may hold more. */
const MAX_REPEL = 20

/** Slider 0 to 1 onto a strength from 0 to 1. Most of its way is for the weak end, where it matters. */
function eased(slider: number): number {
  const s = Math.min(1, Math.max(0, slider))
  return (Math.pow(0.01, 1 - s) - 0.01) / 0.99
}

/** Force simulation over numbered nodes. Pure: the same input gives the same result. */
export class Simulation {
  readonly count: number
  private readonly xs: Float64Array
  private readonly ys: Float64Array
  private readonly vxs: Float64Array
  private readonly vys: Float64Array
  private readonly pairs: Int32Array
  private readonly degree: Uint32Array
  private readonly tree: Quadtree
  /** 1 for a node that does not move by itself. */
  private readonly held: Uint8Array
  private readonly rng = createRng(1)
  private center = 0
  private link = 0
  private distance = 0
  private repel: RepelOptions = { strength: 0, minDistance: REPEL_MIN_DISTANCE, theta: THETA }
  private alpha: number
  private decay = ALPHA_DECAY
  private dragged = -1
  private moving = true

  /** `at` is [x0, y0, x1, y1, ...]. `pairs` is [a0, b0, a1, b1, ...], each pair once. */
  constructor(at: ArrayLike<number>, pairs: ArrayLike<number>, forces: GraphForces, alpha = 1, held?: ArrayLike<number>) {
    const n = at.length / 2
    this.count = n
    this.xs = Float64Array.from({ length: n }, (_, i) => at[2 * i])
    this.ys = Float64Array.from({ length: n }, (_, i) => at[2 * i + 1])
    this.vxs = new Float64Array(n)
    this.vys = new Float64Array(n)
    this.pairs = Int32Array.from(pairs)
    this.degree = new Uint32Array(n)
    for (const i of this.pairs) this.degree[i]++
    this.held = held ? Uint8Array.from(held) : new Uint8Array(n)
    this.tree = new Quadtree(this.xs, this.ys)
    this.alpha = alpha
    this.setForces(forces)
  }

  setForces(forces: GraphForces) {
    this.center = eased(forces.centerStrength)
    this.link = eased(forces.linkStrength)
    this.distance = forces.linkDistance
    this.repel = { ...this.repel, strength: Math.max(1, Math.min(MAX_REPEL, forces.repelStrength) ** 3) }
  }

  /** Raises the energy to `alpha` at least, so the nodes move again. */
  heat(alpha: number) {
    this.alpha = Math.max(this.alpha, alpha)
    this.decay = ALPHA_DECAY
    this.moving = true
  }

  /** Puts a node under the pointer. It stays there, and the others follow. */
  drag(i: number, x: number, y: number) {
    this.dragged = i
    this.xs[i] = x
    this.ys[i] = y
    this.heat(WARM)
  }

  /** Lets go of the dragged node. `quick` brings the graph to rest sooner. */
  release(quick = false) {
    if (this.dragged < 0) return
    this.dragged = -1
    if (quick) this.decay = QUICK_DECAY
  }

  /** Advances one step. Returns whether the graph still moves. */
  step(): boolean {
    if (!this.moving) return false
    this.alpha += ((this.dragged < 0 ? 0 : WARM) - this.alpha) * this.decay
    this.pullToCentre()
    this.pullLinks()
    this.pushApart()
    this.makeRoom()
    const fastest = this.move()
    if (this.dragged < 0 && (this.alpha < ALPHA_MIN || fastest < REST_SPEED)) this.moving = false
    return this.moving
  }

  /** Runs for about `ms` milliseconds or until the graph rests. Returns whether it still moves. */
  work(ms: number): boolean {
    const end = performance.now() + ms
    while (this.step()) if (performance.now() >= end) return true
    return false
  }

  /** [x0, y0, x1, y1, ...] */
  positions(): Float64Array<ArrayBuffer> {
    const out = new Float64Array(2 * this.count)
    for (let i = 0; i < this.count; i++) {
      out[2 * i] = this.xs[i]
      out[2 * i + 1] = this.ys[i]
    }
    return out
  }

  private pullToCentre() {
    const k = this.center * this.alpha
    for (let i = 0; i < this.count; i++) {
      this.vxs[i] -= this.xs[i] * k
      this.vys[i] -= this.ys[i] * k
    }
  }

  /** The end with more links gives way less, and a link between two busy nodes pulls less. */
  private pullLinks() {
    const { xs, ys, vxs, vys, degree, pairs } = this
    for (let p = 0; p < pairs.length; p += 2) {
      const a = pairs[p]
      const b = pairs[p + 1]
      const dx = xs[b] + vxs[b] - xs[a] - vxs[a] || this.jitter()
      const dy = ys[b] + vys[b] - ys[a] - vys[a] || this.jitter()
      const d = Math.sqrt(dx * dx + dy * dy)
      const k = (((d - this.distance) / d) * this.alpha * this.link) / Math.min(degree[a], degree[b])
      const shareB = degree[a] / (degree[a] + degree[b])
      vxs[b] -= dx * k * shareB
      vys[b] -= dy * k * shareB
      vxs[a] += dx * k * (1 - shareB)
      vys[a] += dy * k * (1 - shareB)
    }
  }

  private pushApart() {
    this.tree.build()
    const options = { ...this.repel, strength: this.repel.strength * this.alpha }
    for (let i = 0; i < this.count; i++) if (!this.held[i]) this.tree.repel(i, options, this.vxs, this.vys)
  }

  /** Separates nodes that would stand closer than their room, whatever the energy. */
  private makeRoom() {
    const { xs, ys, vxs, vys } = this
    const room = 2 * NODE_ROOM
    const first = new Map<number, number>()
    const next = new Int32Array(this.count)
    const cell = (v: number) => Math.floor(v / room)
    const key = (cx: number, cy: number) => cx * 0x4000000 + cy
    for (let i = 0; i < this.count; i++) {
      const k = key(cell(xs[i] + vxs[i]), cell(ys[i] + vys[i]))
      next[i] = first.get(k) ?? -1
      first.set(k, i)
    }
    for (let i = 0; i < this.count; i++) {
      const cx = cell(xs[i] + vxs[i])
      const cy = cell(ys[i] + vys[i])
      for (let nx = cx - 1; nx <= cx + 1; nx++) {
        for (let ny = cy - 1; ny <= cy + 1; ny++) {
          for (let j = first.get(key(nx, ny)) ?? -1; j > i; j = next[j]) {
            const dx = xs[i] + vxs[i] - xs[j] - vxs[j] || this.jitter()
            const dy = ys[i] + vys[i] - ys[j] - vys[j] || this.jitter()
            const d2 = dx * dx + dy * dy
            if (d2 >= room * room) continue
            const d = Math.sqrt(d2)
            const k = (((room - d) / d) * COLLIDE_STRENGTH) / 2
            vxs[i] += dx * k
            vys[i] += dy * k
            vxs[j] -= dx * k
            vys[j] -= dy * k
          }
        }
      }
    }
  }

  /** Moves the nodes by their speed and returns the highest one. */
  private move(): number {
    let fastest = 0
    for (let i = 0; i < this.count; i++) {
      if (this.held[i] || i === this.dragged) {
        this.vxs[i] = this.vys[i] = 0
        continue
      }
      this.vxs[i] *= FRICTION
      this.vys[i] *= FRICTION
      this.xs[i] += this.vxs[i]
      this.ys[i] += this.vys[i]
      fastest = Math.max(fastest, Math.abs(this.vxs[i]), Math.abs(this.vys[i]))
    }
    return fastest
  }

  /** Gives two nodes in the same spot a direction to part in. */
  private jitter(): number {
    return (this.rng() - 0.5) * 1e-6
  }
}
