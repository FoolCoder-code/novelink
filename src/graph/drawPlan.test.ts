import { describe, expect, it } from 'vitest'
import type { GraphDisplay } from '@/api/graph'
import { GRAPH_SETTINGS_DEFAULTS } from '@/api/graph'
import {
  ARC_STEP,
  arcControl,
  arrowsFor,
  buildDrawPlan,
  cssColor,
  ellipsize,
  paintFlow,
  parallelSlots,
  splitPlan,
  trimToRim,
  type DrawCommand,
  type EdgeCommand,
  type PlanEdge,
  type PlanNode,
} from './drawPlan'

const display: GraphDisplay = { ...GRAPH_SETTINGS_DEFAULTS.display, showImages: true, edgeLabels: true }
const size = { width: 800, height: 600 }
const view = { zoom: 1, panX: 400, panY: 300 }

const nodes: PlanNode[] = [
  { id: 'a', name: '林默', shape: 'circle', color: 'entity-character', hasImage: true, x: 0, y: 0 },
  { id: 'b', name: '灰港', shape: 'diamond', color: '#2f6b4f', hasImage: false, x: 200, y: 0 },
  { id: 'c', name: '沈舟', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 200 },
]
const edges: PlanEdge[] = [
  { id: 'e1', sourceId: 'a', targetId: 'b', kind: '出身', bidirectional: false, aliasesEnabled: true },
  { id: 'e2', sourceId: 'c', targetId: 'a', kind: '同伴', bidirectional: true, aliasesEnabled: true },
]

const nodeCmds = (cmds: DrawCommand[]) => cmds.filter((c): c is Extract<DrawCommand, { op: 'node' }> => c.op === 'node')
const edgeCmds = (cmds: DrawCommand[]) => cmds.filter((c): c is Extract<DrawCommand, { op: 'edge' }> => c.op === 'edge')

describe('ellipsize', () => {
  it('keeps text that fits and cuts text that does not, with an ellipsis inside the width', () => {
    expect(ellipsize('林默', 12, 108)).toBe('林默')
    const cut = ellipsize('覆'.repeat(200), 12, 108)
    expect(cut.endsWith('…')).toBe(true)
    expect(cut.length).toBeLessThanOrEqual(9)
    expect(ellipsize('', 12, 108)).toBe('')
  })
})

describe('buildDrawPlan', () => {
  it('draws every node at full opacity and every relation quietly with no selection', () => {
    const plan = buildDrawPlan({ nodes, edges, selectedId: null, display }, view, size)
    expect(nodeCmds(plan).map((c) => c.alpha)).toEqual([1, 1, 1])
    expect(edgeCmds(plan).map((c) => c.alpha)).toEqual([0.55, 0.55])
  })

  it('dims nodes and edges outside the selection to 0.2', () => {
    const far: PlanNode = { id: 'z', name: 'far', shape: 'hexagon', color: 'entity-faction', hasImage: false, x: -100, y: -100 }
    const plan = buildDrawPlan({ nodes: [...nodes, far], edges: [...edges, { id: 'e3', sourceId: 'b', targetId: 'z', kind: 'k', bidirectional: false, aliasesEnabled: true }], selectedId: 'a', display }, view, size)
    expect(nodeCmds(plan).map((c) => c.alpha)).toEqual([1, 1, 1, 0.2])
    expect(edgeCmds(plan).map((c) => c.alpha)).toEqual([1, 1, 0.2])
  })

  it('marks the selected node and passes the image flag only when images are shown', () => {
    const selected = nodeCmds(buildDrawPlan({ nodes, edges, selectedId: 'a', display }, view, size))
    expect(selected.find((c) => c.at.x === 400 && c.at.y === 300)).toMatchObject({ selected: true, image: true })
    const hidden = nodeCmds(buildDrawPlan({ nodes, edges, selectedId: 'a', display: { ...display, showImages: false } }, view, size))
    expect(hidden.every((c) => !c.image)).toBe(true)
  })

  it('omits edge labels when they are switched off', () => {
    const plan = buildDrawPlan({ nodes, edges, selectedId: null, display: { ...display, edgeLabels: false } }, view, size)
    expect(plan.some((c) => c.op === 'edgeLabel')).toBe(false)
  })

  type Label = Extract<DrawCommand, { op: 'nodeLabel' | 'edgeLabel' }>
  const labels = (plan: DrawCommand[], op: Label['op']) => plan.filter((c): c is Label => c.op === op)

  it('never leaves a label out: a crowded one stays, faded and beneath the others', () => {
    const crowd: PlanNode[] = [
      { id: 'a', name: '林默', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 0 },
      { id: 'b', name: '沈舟', shape: 'circle', color: 'entity-character', hasImage: false, x: 4, y: 0 },
      { id: 'c', name: '灰港', shape: 'circle', color: 'entity-character', hasImage: false, x: 8, y: 0 },
      { id: 'd', name: '海關', shape: 'circle', color: 'entity-character', hasImage: false, x: 12, y: 0 },
      { id: 'e', name: '碼頭', shape: 'circle', color: 'entity-character', hasImage: false, x: 16, y: 0 },
    ]
    const plan = buildDrawPlan({ nodes: crowd, edges: [], selectedId: null, display: { ...display, edgeLabels: false } }, view, size)
    const names = labels(plan, 'nodeLabel')
    expect(names).toHaveLength(5)
    const faded = names.map((l) => l.alpha < 1)
    expect(faded.some(Boolean)).toBe(true)
    // Faded labels are drawn first, so the readable ones lie on top.
    expect(faded.indexOf(false)).toBeGreaterThan(faded.lastIndexOf(true))
  })

  it('drops a crowded label only when zooming out has faded it past reading', () => {
    const crowd: PlanNode[] = Array.from({ length: 8 }, (_, i) => ({ id: `${i}`, name: '林默', shape: 'circle', color: 'entity-character', hasImage: false, x: i, y: 0 }))
    const count = (zoom: number, focusId: string | null = null) => labels(buildDrawPlan({ nodes: crowd, edges: [], selectedId: null, focusId, display }, { ...view, zoom }, size), 'nodeLabel').length
    expect(count(0.5)).toBe(8)
    expect(count(1, '0')).toBe(8)
    expect(count(0.4)).toBe(8)
    expect(count(0.2)).toBeLessThan(8)
  })

  it('moves a label to another side of its node before fading it', () => {
    const pair: PlanNode[] = [
      { id: 'a', name: '林默', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 0 },
      { id: 'b', name: '灰港', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 60 },
    ]
    const names = labels(buildDrawPlan({ nodes: pair, edges: [], selectedId: null, display }, view, size), 'nodeLabel')
    expect(names).toHaveLength(2)
    expect(names.every((l) => l.alpha === 1)).toBe(true)
  })

  it('keeps the hovered node and its edge labels at full strength, even where crowded', () => {
    const crowd: PlanNode[] = [
      { id: 'a', name: '林默', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 0 },
      { id: 'b', name: '沈舟', shape: 'circle', color: 'entity-character', hasImage: false, x: 4, y: 0 },
    ]
    const names = labels(buildDrawPlan({ nodes: crowd, edges: [], selectedId: null, hoveredId: 'a', display }, view, size), 'nodeLabel')
    expect(names.find((l) => l.text === '林默')!.alpha).toBe(1)
    expect(names[names.length - 1].text).toBe('林默')
  })

  it('shifts an edge label along its edge instead of dropping it', () => {
    const pair: PlanNode[] = [
      { id: 'a', name: '林默', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 0 },
      { id: 'b', name: '灰港', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 70 },
    ]
    const one: PlanEdge[] = [{ id: 'e1', sourceId: 'a', targetId: 'b', kind: '駐地', bidirectional: false, aliasesEnabled: true }]
    const plan = buildDrawPlan({ nodes: pair, edges: one, selectedId: null, display }, view, size)
    expect(labels(plan, 'edgeLabel')).toHaveLength(1)
  })

  it('cuts a very long name, but shows more of it for the hovered node', () => {
    const long: PlanNode[] = [{ id: 'a', name: '覆'.repeat(200), shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 0 }]
    const text = (hoveredId: string | null) =>
      (buildDrawPlan({ nodes: long, edges: [], selectedId: null, hoveredId, display }, view, size).find((c) => c.op === 'nodeLabel') as Extract<DrawCommand, { op: 'nodeLabel' }>).text
    expect(text(null).length).toBeLessThanOrEqual(9)
    expect(text('a').length).toBeGreaterThan(text(null).length)
    expect(text('a').length).toBeLessThan(40)
  })

  it('draws a node with many links bigger, and ends each edge on its own rim', () => {
    const hub: PlanNode = { id: 'h', name: '樞紐', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 0 }
    const spokes: PlanNode[] = Array.from({ length: 31 }, (_, i) => ({
      id: `s${i}`,
      name: `輻射${i}`,
      shape: 'circle',
      color: 'entity-character',
      hasImage: false,
      x: 400 + (i % 4) * 10,
      y: (i - 15) * 60,
    }))
    const links: PlanEdge[] = spokes.map((s, i) => ({ id: `e${i}`, sourceId: 'h', targetId: s.id, kind: 'k', bidirectional: false, aliasesEnabled: true }))
    const plan = buildDrawPlan({ nodes: [hub, ...spokes], edges: links, selectedId: null, display }, view, size)
    const [hubNode, spokeNode] = nodeCmds(plan)
    expect(hubNode.radius).toBeCloseTo(14 * 1.75, 10)
    expect(spokeNode.radius).toBe(14)
    const edge = edgeCmds(plan).find((e) => Math.abs(e.to.y - spokeNode.at.y) < 30 && e.to.x > 0)!
    expect(Math.hypot(edge.from.x - hubNode.at.x, edge.from.y - hubNode.at.y)).toBeCloseTo(hubNode.radius, 5)
    expect(Math.hypot(edge.to.x - spokeNode.at.x, edge.to.y - spokeNode.at.y)).toBeCloseTo(spokeNode.radius, 5)
  })

  it('dims everything but the hovered node and its neighbors, and nothing when the focus is filtered out', () => {
    const far: PlanNode = { id: 'z', name: 'far', shape: 'hexagon', color: 'entity-faction', hasImage: false, x: -100, y: -100 }
    const alphas = (extra: { hoveredId?: string; focusId?: string | null; focusStrength?: number }) =>
      nodeCmds(buildDrawPlan({ nodes: [...nodes, far], edges, selectedId: null, display, ...extra }, view, size)).map((c) => c.alpha)
    expect(alphas({ hoveredId: 'b' })).toEqual([1, 1, 0.2, 0.2])
    expect(alphas({ focusId: 'b', focusStrength: 0.5 })[2]).toBeCloseTo(0.6)
    expect(alphas({ focusId: 'gone' })).toEqual([1, 1, 1, 1])
  })

  it('keeps relation names quiet until one of their ends is selected, and does not dim them twice', () => {
    const third: PlanEdge = { id: 'e3', sourceId: 'b', targetId: 'c', kind: '舊識', bidirectional: false, aliasesEnabled: true }
    const shown = (selectedId: string | null) =>
      Object.fromEntries(labels(buildDrawPlan({ nodes, edges: [...edges, third], selectedId, display }, view, size), 'edgeLabel').map((l) => [l.text, l.alpha]))
    expect(shown(null)).toEqual({ 出身: 0.6, 同伴: 0.6, 舊識: 0.6 })
    expect(shown('a')).toEqual({ 出身: 1, 同伴: 1, 舊識: 0.2 })
  })

  it('shows the names, relation names and arrows around the selected node at any zoom, at a readable size', () => {
    const plan = buildDrawPlan({ nodes, edges, selectedId: 'a', display }, { zoom: 0.2, panX: 400, panY: 300 }, { width: 800, height: 600 })
    const names = labels(plan, 'nodeLabel')
    expect(names.map((l) => l.text).sort()).toEqual(['林默', '沈舟', '灰港'].sort())
    expect(names.every((l) => l.px >= 12)).toBe(true)
    expect(labels(plan, 'edgeLabel').every((l) => l.px >= 11)).toBe(true)
    expect(edgeCmds(plan).map((c) => [c.arrows, c.arrowAlpha])).toEqual([['end', 1], ['both', 1]])
  })

  it('lets the names around the focus cover nodes outside of it', () => {
    const wall: PlanNode[] = Array.from({ length: 81 }, (_, i) => ({ ...nodes[1], id: `w${i}`, name: 'w', x: 200 + ((i % 9) - 4) * 22, y: (Math.floor(i / 9) - 4) * 22 }))
    const shown = (selectedId: string | null) => labels(buildDrawPlan({ nodes: [...nodes, ...wall], edges, selectedId, display }, view, size), 'nodeLabel').find((l) => l.text === '灰港')!
    expect(shown(null).crowded).toBe(true)
    expect(shown('a').crowded).toBeUndefined()
  })

  it('marks the relations of the hovered node, else of the selected one, for moving arrows, and only when asked to', () => {
    const third: PlanEdge = { id: 'e3', sourceId: 'b', targetId: 'c', kind: 'k', bidirectional: false, aliasesEnabled: true }
    const flows = (extra: object) => edgeCmds(buildDrawPlan({ nodes, edges: [...edges, third], selectedId: 'a', display, ...extra }, view, size)).map((c) => c.flows)
    expect(flows({ flow: true })).toEqual([true, true, false])
    expect(flows({ flow: true, selectedId: null, hoveredId: 'a' })).toEqual([true, true, false])
    expect(flows({ flow: true, hoveredId: 'b' })).toEqual([true, false, true])
    expect(flows({ flow: true, selectedId: null })).toEqual([false, false, false])
    expect(flows({})).toEqual([false, false, false])
    expect(flows({ flow: true, display: { ...display, arrows: false } })).toEqual([false, false, false])
  })

  it('makes the names of hubs bigger than the rest and tells the selected one apart', () => {
    const hub = { ...nodes[0], id: 'h' }
    const spokes: PlanNode[] = Array.from({ length: 20 }, (_, i) => ({ ...nodes[1], id: `s${i}`, name: `s${i}`, x: 150 * Math.cos(i), y: 40 * (i - 10) }))
    const links: PlanEdge[] = spokes.map((s) => ({ id: s.id, sourceId: 'h', targetId: s.id, kind: 'k', bidirectional: false, aliasesEnabled: true }))
    const rank = (selectedId: string | null, text: string) => labels(buildDrawPlan({ nodes: [hub, ...spokes], edges: links, selectedId, display }, view, size), 'nodeLabel').find((l) => l.text === text) as Extract<DrawCommand, { op: 'nodeLabel' }>
    expect(rank(null, '林默')).toMatchObject({ rank: 'main' })
    expect(rank(null, '林默').px).toBeGreaterThan(rank(null, 's1').px)
    expect(rank(null, 's1').rank).toBe('plain')
    expect(rank('h', '林默').rank).toBe('selected')
  })

  it('puts the grid and the relations under the moving arrows, and everything else over them', () => {
    const plan = buildDrawPlan({ nodes, edges, selectedId: 'a', display }, view, size)
    const { back, front } = splitPlan(plan)
    expect([...new Set(back.map((c) => c.op))]).toEqual(['grid', 'edge'])
    expect(front.map((c) => c.op)).not.toContain('edge')
    expect([...back, ...front]).toEqual(plan)
  })

  it('keeps the names of busy nodes, and of the hovered one, when zoomed out', () => {
    const spokes: PlanNode[] = Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, name: `輻射${i}`, shape: 'circle', color: 'entity-character', hasImage: false, x: (i - 20) * 90, y: 300 }))
    const hub: PlanNode = { id: 'h', name: '樞紐', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 0 }
    const links: PlanEdge[] = spokes.map((s) => ({ id: s.id, sourceId: 'h', targetId: s.id, kind: 'k', bidirectional: false, aliasesEnabled: true }))
    const names = (hoveredId: string | null) =>
      buildDrawPlan({ nodes: [hub, ...spokes], edges: links, selectedId: null, hoveredId, display }, { ...view, zoom: 0.17 }, size)
        .filter((c): c is Extract<DrawCommand, { op: 'nodeLabel' }> => c.op === 'nodeLabel')
    expect(names(null)).toMatchObject([{ text: '樞紐', px: 12, alpha: 1, rank: 'main' }])
    const hovered = names('s3')
    expect(hovered.map((l) => l.text).sort()).toEqual(['樞紐', '輻射3'].sort())
    expect(hovered.find((l) => l.text === '輻射3')).toMatchObject({ px: 12, alpha: 1 })
  })

  it('hides node labels once zoom falls below the fade threshold', () => {
    const plan = buildDrawPlan({ nodes, edges, selectedId: null, display }, { ...view, zoom: 0.17 }, size)
    expect(plan.some((c) => c.op === 'nodeLabel')).toBe(false)
  })

  it('scales nodes, names and lines with the square root of the zoom', () => {
    const plan = buildDrawPlan({ nodes, edges, selectedId: null, display }, { ...view, zoom: 4 }, { width: 2000, height: 2000 })
    expect(nodeCmds(plan)[0]).toMatchObject({ radius: 28, stroke: 4 })
    expect(plan.find((c) => c.op === 'nodeLabel')).toMatchObject({ px: 24 })
    expect(edgeCmds(plan)[0]).toMatchObject({ width: 2.5, arrowSize: 17 })
  })

  it('fades the arrowheads in between 30% and 80% zoom', () => {
    const first = (zoom: number) => edgeCmds(buildDrawPlan({ nodes, edges, selectedId: null, display }, { ...view, zoom }, size))[0]
    expect(first(0.25).arrows).toBe('none')
    expect(first(0.55)).toMatchObject({ arrows: 'end' })
    expect(first(0.55).arrowAlpha).toBeCloseTo(0.5)
    expect(first(0.8).arrowAlpha).toBe(1)
  })

  it('draws a line that crosses the view with both ends outside, and none that passes by', () => {
    const at = (id: string, x: number, y: number): PlanNode => ({ id, name: id, shape: 'circle', color: 'entity-character', hasImage: false, x, y })
    const link = (id: string, sourceId: string, targetId: string): PlanEdge => ({ id, sourceId, targetId, kind: 'k', bidirectional: false, aliasesEnabled: true })
    const plan = buildDrawPlan({ nodes: [at('l', -3000, 0), at('r', 3000, 0), at('l2', -3000, 2000), at('r2', 3000, 2000)], edges: [link('in', 'l', 'r'), link('out', 'l2', 'r2')], selectedId: null, display }, view, size)
    expect(edgeCmds(plan)).toHaveLength(1)
  })

  it('lets the name of a hub cover small nodes but not the name of another hub', () => {
    const at = (id: string, name: string, x: number, y: number): PlanNode => ({ id, name, shape: 'circle', color: 'entity-character', hasImage: false, x, y })
    const hubs = [at('h1', '第一個樞紐', 0, 0), at('h2', '第二個樞紐', 4, 0), at('h3', '第三個樞紐', 8, 0), at('h4', '第四個樞紐', 12, 0), at('h5', '第五個樞紐', 16, 0)]
    const wall = Array.from({ length: 80 }, (_, i) => at(`w${i}`, 'w', ((i % 10) - 5) * 30, (Math.floor(i / 10) - 4) * 20))
    const spokes = Array.from({ length: 40 }, (_, i) => at(`s${i}`, 's', 0, 5000 + i))
    const links: PlanEdge[] = hubs.flatMap((h) => spokes.map((s) => ({ id: h.id + s.id, sourceId: h.id, targetId: s.id, kind: 'k', bidirectional: false, aliasesEnabled: true })))
    const names = labels(buildDrawPlan({ nodes: [...hubs, ...wall, ...spokes], edges: links, selectedId: null, display }, view, size), 'nodeLabel').filter((l) => l.text.endsWith('樞紐'))
    expect(names).toHaveLength(5)
    // Four sides for five hubs in one spot: the last one has nowhere to go.
    expect(names.filter((l) => l.crowded)).toHaveLength(1)
    expect(names.filter((l) => !l.crowded).every((l) => l.alpha === 1)).toBe(true)
  })

  it('ends the arrow tip on the target rim at every zoom', () => {
    for (const zoom of [0.5, 2]) {
      const plan = buildDrawPlan({ nodes, edges, selectedId: null, display }, { ...view, zoom }, size)
      const [edge] = edgeCmds(plan)
      const target = nodeCmds(plan)[1]
      expect(Math.hypot(edge.to.x - target.at.x, edge.to.y - target.at.y)).toBeCloseTo(target.radius)
    }
  })

  it('maps type colors to CSS variables or keeps hex values', () => {
    const plan = nodeCmds(buildDrawPlan({ nodes, edges, selectedId: null, display }, view, size))
    expect(plan.map((c) => c.color)).toEqual(['--entity-character', '#2f6b4f', '--entity-character'])
  })

  it('offsets the grid by the pan so dots stay fixed to the canvas', () => {
    const grid = buildDrawPlan({ nodes: [], edges: [], selectedId: null, display }, { zoom: 1, panX: 410, panY: 300 }, size)[0]
    expect(grid).toMatchObject({ op: 'grid', spacing: 16, offsetX: 10, offsetY: 12 })
  })
})

describe('edge helpers', () => {
  it('chooses arrowheads for one-way, two-way and hidden arrows', () => {
    expect(arrowsFor(edges[0], true)).toBe('end')
    expect(arrowsFor(edges[1], true)).toBe('both')
    expect(arrowsFor(edges[0], false)).toBe('none')
  })

  it('trims a long line to the rims and leaves a short one alone', () => {
    const [start, end] = trimToRim({ x: 0, y: 0 }, { x: 100, y: 0 }, 20)
    expect(start).toEqual({ x: 20, y: 0 })
    expect(end).toEqual({ x: 80, y: 0 })
    expect(trimToRim({ x: 0, y: 0 }, { x: 10, y: 0 }, 20)).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }])
  })

  it('resolves colors to variable names or hex', () => {
    expect(cssColor('entity-event')).toBe('--entity-event')
    expect(cssColor('#AABBCC')).toBe('#AABBCC')
    expect(cssColor('not a color')).toBe('--ink-muted')
  })
})

describe('parallel edges', () => {
  const pair: PlanNode[] = [
    { id: 'a', name: 'A', shape: 'circle', color: 'entity-character', hasImage: false, x: 0, y: 0 },
    { id: 'b', name: 'B', shape: 'circle', color: 'entity-character', hasImage: false, x: 200, y: 0 },
  ]
  const edge = (id: string, sourceId: string, targetId: string, bidirectional = false): PlanEdge => ({
    id,
    sourceId,
    targetId,
    kind: id,
    bidirectional,
    aliasesEnabled: true,
  })
  const plan = (edges: PlanEdge[]) => buildDrawPlan({ nodes: pair, edges, selectedId: null, display }, view, size)
  const arcs = (cmds: DrawCommand[]) => cmds.filter((c): c is Extract<DrawCommand, { op: 'edge' }> => c.op === 'edge')
  const labels = (cmds: DrawCommand[]) => cmds.filter((c): c is Extract<DrawCommand, { op: 'edgeLabel' }> => c.op === 'edgeLabel')

  it('keeps a single edge straight', () => {
    expect(arcs(plan([edge('e1', 'a', 'b')]))[0].control).toBeUndefined()
  })

  it('bends two parallel edges to opposite sides', () => {
    const [first, second] = arcs(plan([edge('e1', 'a', 'b'), edge('e2', 'a', 'b')]))
    expect(first.control!.y - view.panY).toBeCloseTo(-ARC_STEP)
    expect(second.control!.y - view.panY).toBeCloseTo(ARC_STEP)
  })

  it('keeps the middle of three parallel edges straight and bends the others', () => {
    const cmds = arcs(plan([edge('e1', 'a', 'b'), edge('e2', 'a', 'b'), edge('e3', 'a', 'b')]))
    expect(cmds[0].control!.y - view.panY).toBeCloseTo(-ARC_STEP * 2)
    expect(cmds[1].control).toBeUndefined()
    expect(cmds[2].control!.y - view.panY).toBeCloseTo(ARC_STEP * 2)
  })

  it('gives an opposite-direction pair two mirrored arcs, with arrows at their own ends', () => {
    const cmds = arcs(plan([edge('e1', 'a', 'b'), edge('e2', 'b', 'a')]))
    expect(cmds[0].control!.y + cmds[1].control!.y).toBeCloseTo(2 * view.panY)
    expect(cmds[0].control!.y).not.toBeCloseTo(cmds[1].control!.y)
    expect(cmds[0].arrows).toBe('end')
    expect(cmds[1].arrows).toBe('end')
    expect(cmds[1].to.x).toBeLessThan(cmds[1].from.x)
  })

  it('places each arc label on its own arc so labels do not overlap', () => {
    const cmds = plan([edge('e1', 'a', 'b'), edge('e2', 'a', 'b'), edge('e3', 'a', 'b')])
    const ys = labels(cmds).map((c) => c.at.y)
    expect(ys).toHaveLength(3)
    expect(new Set(ys.map((y) => Math.round(y))).size).toBe(3)
    // Each label sits at half its control offset, so neighbours are one ARC_STEP apart.
    expect(Math.min(...ys)).toBeCloseTo(view.panY - ARC_STEP)
    expect(Math.max(...ys)).toBeCloseTo(view.panY + ARC_STEP)
  })

  it('groups edges by unordered pair and gives each a stable slot', () => {
    const slots = parallelSlots([edge('e2', 'b', 'a'), edge('e1', 'a', 'b'), edge('e3', 'a', 'c')])
    expect(slots.get('e1')).toEqual({ index: 0, count: 2 })
    expect(slots.get('e2')).toEqual({ index: 1, count: 2 })
    expect(slots.get('e3')).toEqual({ index: 0, count: 1 })
  })

  it('returns no control point for a slot of a lone edge', () => {
    expect(arcControl({ x: 0, y: 0 }, { x: 10, y: 0 }, { index: 0, count: 1 })).toBeUndefined()
  })
})

describe('paintFlow', () => {
  /** Where the tips of the arrows are, in the order they are drawn. */
  function tips(edge: Partial<EdgeCommand>, seconds: number, phases?: Map<string, number>, dt = 0) {
    const out: { x: number; y: number }[] = []
    const alpha: number[] = []
    const ctx = { clearRect() {}, beginPath() {}, lineTo() {}, closePath() {}, fill() { alpha.push(this.globalAlpha) }, moveTo: (x: number, y: number) => out.push({ x, y }), globalAlpha: 1, fillStyle: '' }
    const base: EdgeCommand = { op: 'edge', from: { x: 0, y: 0 }, to: { x: 140, y: 0 }, width: 1, alpha: 1, color: '--ink', arrows: 'end', arrowSize: 8, arrowAlpha: 1, flows: true, key: 'r1' }
    paintFlow(ctx as unknown as CanvasRenderingContext2D, [{ ...base, ...edge }], seconds, size, (c) => c, phases, dt)
    return { out, alpha: alpha[0] }
  }

  it('goes from the start of the relation to its end, and starts again', () => {
    expect(tips({}, 0.25).out[0].x).toBeCloseTo(35)
    expect(tips({}, 0.75).out[0].x).toBeCloseTo(105)
    expect(tips({}, 1.25).out[0].x).toBeCloseTo(35)
  })

  it('goes both ways on a two-way relation', () => {
    expect(tips({ arrows: 'both' }, 0.25).out.map((p) => Math.round(p.x))).toEqual([35, 105])
  })

  it('follows the bend of a curved relation', () => {
    expect(tips({ control: { x: 70, y: 100 } }, 0.45).out[0].y).toBeGreaterThan(20)
  })

  it('fades in and out at the ends, so starting again does not jump', () => {
    expect(tips({}, 0.001).alpha).toBeLessThan(0.05)
    expect(tips({}, 0.5).alpha).toBe(1)
    expect(tips({}, 0.999).alpha).toBeLessThan(0.05)
  })

  it('keeps an arrow where it was along a relation that stretches between frames, as when a node is dragged', () => {
    const phases = new Map<string, number>()
    // 30% of the way along a 140px relation, deep into the session.
    expect(tips({}, 1000.3, phases).out[0].x).toBeCloseTo(42)
    // The relation doubles; one frame later the arrow is still about 30% along it, not thrown to another place.
    const next = tips({ to: { x: 280, y: 0 } }, 1000.316, phases, 0.016).out[0].x / 280
    expect(next).toBeCloseTo(0.308, 3)
  })

  it('forgets relations that stop flowing', () => {
    const phases = new Map<string, number>()
    tips({}, 1, phases)
    tips({ key: 'r2' }, 1.1, phases, 0.1)
    expect([...phases.keys()]).toEqual(['r2'])
  })

  it('takes neither too long on a long relation nor too short on a short one', () => {
    expect(tips({ to: { x: 14_000, y: 0 } }, 1.3).out[0].x).toBeCloseTo(7000)
    expect(tips({ to: { x: 14, y: 0 } }, 0.45).out[0].x).toBeCloseTo(7)
  })
})
