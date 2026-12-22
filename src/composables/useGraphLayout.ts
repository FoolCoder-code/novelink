import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { GraphForces } from '@/api/graph'
import { linkPairs, type LayoutLink, type Point } from '@/graph/layout'
import { SimHost, type FromSim, type ToSim } from '@/graph/simHost'

interface Port {
  post(message: ToSim): void
  close(): void
}

/** The simulation in its own thread, so neither side waits for the other. Tests have no workers. */
function openPort(receive: (message: FromSim) => void): Port {
  if (typeof Worker === 'undefined') {
    const host = new SimHost(receive)
    return { post: (message) => host.receive(message), close: () => host.stop() }
  }
  const worker = new Worker(new URL('../graph/sim.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<FromSim>) => receive(event.data)
  return { post: (message) => worker.postMessage(message), close: () => worker.terminate() }
}

/** Longest that the next visit waits for the last one. A thread that died must not keep the page shut. */
const LEAVE_MS = 10_000

let leaving: Promise<unknown> = Promise.resolve()

/** Ends when the graph that was still moving when its page closed is at rest and stored. */
export function graphLeft(): Promise<unknown> {
  return leaving
}

export interface LayoutRun {
  ids: string[]
  links: LayoutLink[]
  forces: GraphForces
  /** Where every node starts. */
  at: Map<string, Point>
  /** Energy to start from: 1 for a new layout, less for a change of one that is there. */
  alpha: number
  /** Nodes that stay where they are. */
  held?: (id: string) => boolean
  /** Shows only the result. */
  hidden?: boolean
}

interface Handlers {
  /** New positions to draw. */
  show(at: Map<string, Point>): void
  /** Final positions. Store these. */
  rest(at: Map<string, Point>): void
  /** The final positions of a graph whose page has closed meanwhile. */
  leave(at: Map<string, Point>): Promise<unknown>
}

/** Runs one layout of the graph at a time. */
export function useGraphLayout(handlers: Handlers) {
  /** `shown` sends every step. `hidden` only shows the result. */
  const running = ref<'shown' | 'hidden' | null>(null)
  let port: Port | null = null
  let ids: string[] = []
  let index = new Map<string, number>()
  let round = 0
  let onLeft: ((at: Map<string, Point>) => void) | null = null

  function receive({ run, at, rests }: FromSim) {
    // Steps of a run that was replaced can still be on their way.
    if (run !== round || !running.value) return
    const points = new Map(ids.map((id, i) => [id, { x: at[2 * i], y: at[2 * i + 1] }]))
    if (!rests) return handlers.show(points)
    running.value = null
    if (onLeft) onLeft(points)
    else handlers.rest(points)
  }

  function start(layout: LayoutRun) {
    port ??= openPort(receive)
    ids = layout.ids
    index = new Map(ids.map((id, i) => [id, i]))
    const at = Float64Array.from(ids.flatMap((id) => [layout.at.get(id)!.x, layout.at.get(id)!.y]))
    const held = layout.held && Uint8Array.from(ids, (id) => (layout.held!(id) ? 1 : 0))
    port.post({ type: 'start', run: ++round, at, pairs: linkPairs(ids, layout.links), forces: { ...layout.forces }, alpha: layout.alpha, held })
    running.value = layout.hidden ? 'hidden' : 'shown'
    if (layout.hidden || document.hidden) port.post({ type: 'finish' })
  }

  /** Drops the running layout. What it has shown stays. */
  function stop() {
    round++
    running.value = null
    port?.post({ type: 'stop' })
  }

  /** Runs the layout to its end at once and shows only the result. */
  function finish() {
    if (!running.value) return
    running.value = 'hidden'
    port?.post({ type: 'finish' })
  }

  function drag(id: string, { x, y }: Point) {
    const node = index.get(id)
    if (node !== undefined) port?.post({ type: 'drag', node, x, y })
  }

  // A hidden window draws nothing, so the steps need not wait for each other.
  const onVisibility = () => document.hidden && running.value && port?.post({ type: 'finish' })

  onMounted(() => document.addEventListener('visibilitychange', onVisibility))
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisibility)
    if (!running.value) return port?.close()
    const rested = new Promise<Map<string, Point>>((resolve) => (onLeft = resolve))
    // The entry may be gone by then, or the project closed. The next visit then lays the graph out again.
    const stored = rested.then((at) => handlers.leave(at)).catch(() => undefined)
    leaving = Promise.race([stored, new Promise((resolve) => setTimeout(resolve, LEAVE_MS))]).then(() => port?.close())
    port?.post({ type: 'finish' })
  })

  return {
    running,
    start,
    stop,
    finish,
    drag,
    release: (quick: boolean) => port?.post({ type: 'release', quick }),
    setForces: (forces: GraphForces) => port?.post({ type: 'forces', forces: { ...forces } }),
  }
}
