import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SimHost, type FromSim, type ToSim } from './simHost'

const forces = { centerStrength: 0.52, repelStrength: 10, linkStrength: 1, linkDistance: 250 }
const start = (run = 1): ToSim => ({ type: 'start', run, at: Float64Array.from([0, 0, 40, 0]), pairs: Int32Array.from([0, 1]), forces, alpha: 1 })

let sent: FromSim[]
let host: SimHost

beforeEach(() => {
  vi.useFakeTimers()
  sent = []
  host = new SimHost((message) => sent.push(message))
})
afterEach(() => vi.useRealTimers())

describe('SimHost', () => {
  it('sends one step per frame and stops by itself, with the last message marked', async () => {
    host.receive(start())
    await vi.advanceTimersByTimeAsync(170)
    expect(sent.length).toBeGreaterThanOrEqual(9)
    expect(sent.length).toBeLessThanOrEqual(10)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(sent.filter((m) => m.rests)).toEqual([sent.at(-1)])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('finish sends only the result, which is the one that the steps come to', async () => {
    host.receive(start())
    await vi.advanceTimersByTimeAsync(20_000)
    const watched = sent.at(-1)!.at
    sent.length = 0
    host.receive(start(2))
    host.receive({ type: 'finish' })
    await vi.advanceTimersByTimeAsync(100)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ run: 2, rests: true })
    expect([...sent[0].at]).toEqual([...watched])
  })

  it('finish lets go of a dragged node, which would keep it running for ever', async () => {
    host.receive(start())
    host.receive({ type: 'drag', node: 0, x: 900, y: 0 })
    host.receive({ type: 'finish' })
    await vi.advanceTimersByTimeAsync(100)
    expect(sent.at(-1)!.rests).toBe(true)
  })

  it('a new start replaces the run, and stop ends it', async () => {
    host.receive(start(1))
    host.receive(start(2))
    await vi.advanceTimersByTimeAsync(100)
    expect(sent.every((m) => m.run === 2)).toBe(true)
    sent.length = 0
    host.receive({ type: 'stop' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(sent).toHaveLength(0)
    host.receive({ type: 'release', quick: false })
    expect(vi.getTimerCount()).toBe(0)
  })
})
