import type { GraphForces } from '@/api/graph'
import type { LayoutLink, Point } from './layout'
import { accumulateRepulsion, buildQuadtree, type Field, type RepelOptions } from './quadtree'

export interface SimNode extends Point {
  id: string
  pinned: boolean
}

export interface MovedPoint extends Point {
  id: string
}

/** Frames of cooling after release before the system is forced to rest. */
export const SIM_MAX_FRAMES = 120
const REPEL_SCALE = 2500
const REPEL_RANGE_LINKS = 3
const SPRING_RATE = 0.08
const CENTER_RATE = 0.02
const THETA = 0.9
const FRICTION = 0.6
const ALPHA_DECAY = 0.97
/** Alpha never drops below this while the pointer holds a node, so only nearby forces stay strong. */
const HOLD_ALPHA = 0.5
const ALPHA_MIN = 0.001
const REST_ENERGY = 1e-3
const MAX_FORCE = 40
const MAX_SPEED = 60
const MAX_DT = 2

/**
 * Live force simulation. The dragged node is fixed to the pointer and every other unpinned node
 * follows the springs, repulsion and centre pull. Pure: a fixed time step gives the same result.
 */
export class Simulation {
  private readonly ids: string[]
  private readonly index = new Map<string, number>()
  private readonly xs: Float64Array
  private readonly ys: Float64Array
  private readonly vxs: Float64Array
  private readonly vys: Float64Array
  private readonly forces: Float64Array
  private readonly fixed: Uint8Array
  private readonly pairs: Int32Array
  private readonly linked: Uint8Array
  private readonly repel: RepelOptions
  private readonly springK: number
  private readonly centerK: number
  private readonly restDistance: number
  private dragging = false
  private held = -1
  private alpha = 1
  private cooled = 0
  private active = true

  constructor(nodes: SimNode[], links: LayoutLink[], forces: GraphForces) {
    const n = nodes.length
    this.ids = nodes.map((node) => node.id)
    nodes.forEach((node, i) => this.index.set(node.id, i))
    this.xs = Float64Array.from(nodes, (node) => node.x)
    this.ys = Float64Array.from(nodes, (node) => node.y)
    this.vxs = new Float64Array(n)
    this.vys = new Float64Array(n)
    this.forces = new Float64Array(2 * n)
    this.fixed = Uint8Array.from(nodes, (node) => (node.pinned ? 1 : 0))
    this.pairs = Int32Array.from(this.linkPairs(links))
    this.linked = new Uint8Array(n)
    for (const i of this.pairs) this.linked[i] = 1
    this.repel = {
      strength: forces.repelStrength * REPEL_SCALE,
      cutoff: Math.max(forces.linkDistance * REPEL_RANGE_LINKS, 1),
      theta: THETA,
    }
    this.springK = SPRING_RATE * forces.linkStrength
    this.centerK = CENTER_RATE * forces.centerStrength
    this.restDistance = forces.linkDistance
  }

  /** Pins the dragged node at (x, y) and restarts the full-energy simulation. */
  drag(id: string, x: number, y: number) {
    const i = this.index.get(id)
    if (i === undefined) return
    this.fixed[i] = 1
    this.held = i
    this.xs[i] = x
    this.ys[i] = y
    this.vxs[i] = 0
    this.vys[i] = 0
    this.dragging = true
    this.alpha = Math.max(this.alpha, HOLD_ALPHA)
    this.cooled = 0
    this.active = true
  }

  /** Stops holding the dragged node. An isolated node is freed and joins the forces. A linked one stays pinned. */
  release() {
    if (!this.dragging) return
    this.dragging = false
    if (this.held >= 0 && !this.linked[this.held]) this.fixed[this.held] = 0
    this.held = -1
    this.cooled = 0
    this.active = true
  }

  /** Advances one frame. `dt` is a fraction of a frame, clamped to [0, 2]. Returns whether more frames are needed. */
  step(dt = 1): boolean {
    if (!this.active) return false
    const h = Math.min(Math.max(dt, 0), MAX_DT)
    this.alpha = this.dragging ? Math.max(this.alpha, HOLD_ALPHA) : this.alpha * Math.pow(ALPHA_DECAY, h)
    this.computeForces()
    this.integrate(h)
    if (!this.dragging) {
      this.cooled += 1
      if (this.alpha < ALPHA_MIN || this.energy() < REST_ENERGY || this.cooled >= SIM_MAX_FRAMES) this.active = false
    }
    return this.active
  }

  /** Runs up to `frames` steps in one call. Used for reduced motion, where the result lands in one step. */
  advance(frames: number, dt = 1): boolean {
    for (let f = 0; f < frames && this.active; f++) this.step(dt)
    return this.active
  }

  isActive(): boolean {
    return this.active
  }

  isDragging(): boolean {
    return this.dragging
  }

  /** Positions of every unpinned node. Pinned nodes are omitted because they never move. */
  movedPoints(): MovedPoint[] {
    const out: MovedPoint[] = []
    for (let i = 0; i < this.ids.length; i++) {
      if (!this.fixed[i]) out.push({ id: this.ids[i], x: this.xs[i], y: this.ys[i] })
    }
    return out
  }

  isPinned(id: string): boolean {
    const i = this.index.get(id)
    return i !== undefined && this.fixed[i] === 1
  }

  position(id: string): Point | undefined {
    const i = this.index.get(id)
    return i === undefined ? undefined : { x: this.xs[i], y: this.ys[i] }
  }

  /** Mean squared speed of the unpinned nodes. Near zero means the system is at rest. */
  energy(): number {
    let sum = 0
    let count = 0
    for (let i = 0; i < this.ids.length; i++) {
      if (this.fixed[i]) continue
      sum += this.vxs[i] * this.vxs[i] + this.vys[i] * this.vys[i]
      count++
    }
    return count === 0 ? 0 : sum / count
  }

  private linkPairs(links: LayoutLink[]): number[] {
    const pairs: number[] = []
    for (const link of links) {
      const a = this.index.get(link.source)
      const b = this.index.get(link.target)
      if (a !== undefined && b !== undefined && a !== b) pairs.push(a, b)
    }
    return pairs
  }

  private computeForces() {
    const n = this.ids.length
    this.forces.fill(0)
    const field: Field = { xs: this.xs, ys: this.ys }
    if (this.repel.strength > 0 && n > 1) {
      const root = buildQuadtree(field, n)
      for (let i = 0; i < n; i++) {
        if (!this.fixed[i]) accumulateRepulsion(root, i, field, this.repel, this.forces)
      }
    }
    for (let p = 0; p < this.pairs.length; p += 2) {
      const a = this.pairs[p]
      const b = this.pairs[p + 1]
      const dx = this.xs[b] - this.xs[a]
      const dy = this.ys[b] - this.ys[a]
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d === 0) continue
      const stretch = ((d - this.restDistance) * this.springK) / d
      this.forces[2 * a] += dx * stretch
      this.forces[2 * a + 1] += dy * stretch
      this.forces[2 * b] -= dx * stretch
      this.forces[2 * b + 1] -= dy * stretch
    }
    for (let i = 0; i < n; i++) {
      this.forces[2 * i] -= this.xs[i] * this.centerK
      this.forces[2 * i + 1] -= this.ys[i] * this.centerK
    }
  }

  private integrate(h: number) {
    const damping = Math.pow(FRICTION, h)
    for (let i = 0; i < this.ids.length; i++) {
      if (this.fixed[i]) {
        this.vxs[i] = 0
        this.vys[i] = 0
        continue
      }
      const fx = clamp(this.forces[2 * i], MAX_FORCE) * this.alpha
      const fy = clamp(this.forces[2 * i + 1], MAX_FORCE) * this.alpha
      let vx = (this.vxs[i] + fx * h) * damping
      let vy = (this.vys[i] + fy * h) * damping
      const speed = Math.sqrt(vx * vx + vy * vy)
      if (speed > MAX_SPEED) {
        vx = (vx * MAX_SPEED) / speed
        vy = (vy * MAX_SPEED) / speed
      }
      this.vxs[i] = vx
      this.vys[i] = vy
      this.xs[i] += vx * h
      this.ys[i] += vy * h
    }
  }
}

function clamp(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value))
}
