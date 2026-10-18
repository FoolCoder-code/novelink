import { describe, expect, it } from 'vitest'
import type { GraphDisplay } from '@/api/graph'
import { GRAPH_SETTINGS_DEFAULTS } from '@/api/graph'
import {
  ARC_STEP,
  arcControl,
  arrowsFor,
  buildDrawPlan,
  cssColor,
  parallelSlots,
  trimToRim,
  type DrawCommand,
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

describe('buildDrawPlan', () => {
  it('draws every node and edge at full opacity with no selection', () => {
    const plan = buildDrawPlan({ nodes, edges, selectedId: null, display }, view, size)
    expect(nodeCmds(plan).map((c) => c.alpha)).toEqual([1, 1, 1])
    expect(edgeCmds(plan).map((c) => c.alpha)).toEqual([1, 1])
  })

  it('dims nodes and edges outside the selection to 0.4', () => {
    const far: PlanNode = { id: 'z', name: 'far', shape: 'hexagon', color: 'entity-faction', hasImage: false, x: -100, y: -100 }
    const plan = buildDrawPlan({ nodes: [...nodes, far], edges: [...edges, { id: 'e3', sourceId: 'b', targetId: 'z', kind: 'k', bidirectional: false, aliasesEnabled: true }], selectedId: 'a', display }, view, size)
    expect(nodeCmds(plan).map((c) => c.alpha)).toEqual([1, 1, 1, 0.4])
    expect(edgeCmds(plan).map((c) => c.alpha)).toEqual([1, 1, 0.4])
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

  it('hides node labels once zoom falls below the fade threshold', () => {
    const plan = buildDrawPlan({ nodes, edges, selectedId: null, display }, { ...view, zoom: 0.2 }, size)
    expect(plan.some((c) => c.op === 'nodeLabel')).toBe(false)
  })

  it('scales node radius, stroke, label size and edge width with the zoom', () => {
    const plan = buildDrawPlan({ nodes, edges, selectedId: null, display }, { ...view, zoom: 2 }, size)
    expect(nodeCmds(plan)[0]).toMatchObject({ radius: 44, stroke: 4 })
    expect(plan.find((c) => c.op === 'nodeLabel')).toMatchObject({ px: 24 })
    expect(edgeCmds(plan)[0].width).toBe(3)
  })

  it('scales the edge label and arrow with the zoom, both at 2x and 0.5x', () => {
    const zoomed = (zoom: number) => buildDrawPlan({ nodes, edges, selectedId: null, display }, { ...view, zoom }, size)
    expect(zoomed(2).find((c) => c.op === 'edgeLabel')).toMatchObject({ px: 22 })
    expect(edgeCmds(zoomed(2))[0].arrowSize).toBe(18)
    expect(zoomed(0.5).find((c) => c.op === 'edgeLabel')).toMatchObject({ px: 7 })
    expect(edgeCmds(zoomed(0.5))[0].arrowSize).toBe(4.5)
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
