import { writeFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import type { GraphForces } from '@/api/graph'
import { GRAPH_SETTINGS_DEFAULTS } from '@/api/graph'
import { buildDrawPlan } from './drawPlan'
import { createRng, linkPairs, type LayoutLink } from './layout'
import { Simulation } from './physics'

const FORCES: GraphForces = { centerStrength: 0.52, repelStrength: 10, linkStrength: 1, linkDistance: 250 }

/** A tree plus 0.5n extra links, nodes scattered on a disc: roughly a novel's relation graph. */
function graph(n: number) {
  const rng = createRng(7)
  const nodes = Array.from({ length: n }, (_, i) => {
    const a = rng() * Math.PI * 2
    const r = Math.sqrt(rng()) * Math.sqrt(n) * 120
    return { id: `n${i}`, x: Math.cos(a) * r, y: Math.sin(a) * r }
  })
  const links: LayoutLink[] = []
  for (let i = 1; i < n; i++) links.push({ source: `n${i}`, target: `n${Math.floor(rng() * i)}` })
  for (let i = 0; i < n / 2; i++) links.push({ source: `n${Math.floor(rng() * n)}`, target: `n${Math.floor(rng() * n)}` })
  return { nodes, links }
}

/** Run with `GRAPH_BENCH=/tmp/bench pnpm vitest run src/graph/physics.bench.test.ts`. Skipped otherwise. */
describe.runIf(process.env.GRAPH_BENCH)('simulation cost per frame', () => {
  it('prints ms per step for 500 to 5000 nodes', () => {
    const rows: string[] = ['nodes | ms/step | steps to rest | total ms to rest']
    for (let n = 500; n <= 5000; n += 500) {
      const { nodes, links } = graph(n)
      const sim = new Simulation(nodes.flatMap((node) => [node.x, node.y]), linkPairs(nodes.map((node) => node.id), links), FORCES)
      let steps = 1
      const start = performance.now()
      while (sim.step()) steps++
      const ms = performance.now() - start
      rows.push(`${n} | ${(ms / steps).toFixed(2)} | ${steps} | ${ms.toFixed(0)}`)
    }
    writeFileSync(`${process.env.GRAPH_BENCH}-${rows[0].length}.txt`, rows.join('\n'))
  }, 600_000)

  it('prints ms per draw plan at three zooms', () => {
    const display = { ...GRAPH_SETTINGS_DEFAULTS.display, edgeLabels: true }
    const rows = ['nodes | zoom 0.3 | zoom 0.6 | zoom 1.0   (ms per buildDrawPlan, 1600x900 view)']
    for (let n = 500; n <= 5000; n += 500) {
      const { nodes, links } = graph(n)
      const planNodes = nodes.map((node) => ({ ...node, name: `角色${node.id}`, shape: 'circle', color: 'entity-character', hasImage: false }))
      const edges = links.map((l, i) => ({ id: `e${i}`, sourceId: l.source, targetId: l.target, kind: '同伴', bidirectional: false, aliasesEnabled: true }))
      const cells = [0.3, 0.6, 1].map((zoom) => {
        const view = { zoom, panX: 800, panY: 450 }
        buildDrawPlan({ nodes: planNodes, edges, selectedId: 'n1', display }, view, { width: 1600, height: 900 })
        const s = performance.now()
        for (let i = 0; i < 3; i++) buildDrawPlan({ nodes: planNodes, edges, selectedId: 'n1', display }, view, { width: 1600, height: 900 })
        return ((performance.now() - s) / 3).toFixed(1)
      })
      rows.push(`${n} | ${cells.join(' | ')}`)
    }
    writeFileSync(`${process.env.GRAPH_BENCH}-${rows[0].length}.txt`, rows.join('\n'))
  }, 600_000)
})
