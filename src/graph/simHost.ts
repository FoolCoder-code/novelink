import type { GraphForces } from '@/api/graph'
import { Simulation, WARM } from './physics'

const STEP_MS = 1000 / 60
/** Longest stretch of work without looking at the messages, when nobody watches the steps. */
const SLICE_MS = 8

export type ToSim =
  | { type: 'start'; run: number; at: Float64Array; pairs: Int32Array; forces: GraphForces; alpha: number; held?: Uint8Array }
  | { type: 'forces'; forces: GraphForces }
  | { type: 'drag'; node: number; x: number; y: number }
  /** `quick` brings the graph to rest sooner. */
  | { type: 'release'; quick: boolean }
  /** Nobody watches: run to rest at full speed and send only the result. */
  | { type: 'finish' }
  | { type: 'stop' }

export interface FromSim {
  /** The run these positions belong to. */
  run: number
  at: Float64Array<ArrayBuffer>
  rests: boolean
}

/** Runs one simulation at a time and sends its positions. Lives in the worker, or in the page where there is none. */
export class SimHost {
  private readonly send: (message: FromSim) => void
  private sim: Simulation | null = null
  private run = 0
  private hurry = false
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(send: (message: FromSim) => void) {
    this.send = send
  }

  receive(message: ToSim) {
    if (message.type === 'start') {
      this.sim = new Simulation(message.at, message.pairs, message.forces, message.alpha, message.held)
      this.run = message.run
      this.hurry = false
      return this.wake()
    }
    if (!this.sim) return
    switch (message.type) {
      case 'forces':
        this.sim.setForces(message.forces)
        this.sim.heat(WARM)
        break
      case 'drag':
        this.hurry = false
        this.sim.drag(message.node, message.x, message.y)
        break
      case 'release':
        this.sim.release(message.quick)
        break
      case 'stop':
        return this.stop()
      case 'finish':
        // A node that is still held would keep the graph moving for ever.
        this.sim.release()
        this.hurry = true
        if (this.timer !== null) clearTimeout(this.timer)
        this.timer = null
        break
    }
    this.wake()
  }

  stop() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    this.sim = null
  }

  private wake() {
    this.timer ??= setTimeout(this.tick, this.hurry ? 0 : STEP_MS)
  }

  private readonly tick = () => {
    const started = performance.now()
    this.timer = null
    if (!this.sim) return
    const moves = this.hurry ? this.sim.work(SLICE_MS) : this.sim.step()
    if (!moves || !this.hurry) this.send({ run: this.run, at: this.sim.positions(), rests: !moves })
    if (!moves) this.sim = null
    // The next step is due one frame after this one began, however long it took.
    else this.timer = setTimeout(this.tick, this.hurry ? 0 : Math.max(0, STEP_MS - (performance.now() - started)))
  }
}
