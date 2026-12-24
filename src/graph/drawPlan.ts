import type { GraphDisplay } from '@/api/graph'
import { isEntityColorToken, isHexColor, needsContrastOutline } from '@/db/entityVisual'
import { edgeAlpha, litNodeIds, nodeAlpha } from './emphasis'
import { arrowFade, degreeMap, degreeScale, nodeRadius, screenSizes } from './scale'
import { labelFade, toScreen, type Viewport } from './viewport'
import type { Point } from './layout'

export const GRID_SPACING = 16
/** Space between a node and its name. */
const LABEL_SPACE = 3
/** Opacity of a relation and of its name while neither end is in focus. */
const QUIET_EDGE = 0.55
const QUIET_KIND = 0.6
/** How much further out than relation names the names of the nodes stay. */
const NAME_STAYS = 1.4
/** The name of a hub is this much bigger. */
const BUSY_NAME = 1.2
/** Around the focus the names and arrows can be read at any zoom. */
const FOCUSED_KIND_PX = 11
const FOCUSED_ARROW_PX = 7

export interface PlanNode extends Point {
  id: string
  name: string
  shape: string
  color: string
  hasImage: boolean
}

export interface PlanEdge {
  id: string
  sourceId: string
  targetId: string
  kind: string
  bidirectional: boolean
  aliasesEnabled: boolean
}

export interface PlanInput {
  nodes: PlanNode[]
  edges: PlanEdge[]
  selectedId: string | null
  /** The node under the pointer. Its labels, and those of its edges, are never faded. */
  hoveredId?: string | null
  /** The node whose neighborhood stays bright. Defaults to the hovered node, else the selected one. */
  focusId?: string | null
  /** How far the rest has faded, 0 to 1. */
  focusStrength?: number
  /** Relations per entry in the whole graph. A filter then changes no sizes. Defaults to the edges given. */
  degrees?: Map<string, number>
  /** Arrows travel along the relations of the hovered node, else of the selected one, instead of standing at their ends. */
  flow?: boolean
  display: GraphDisplay
}

export interface PlanSize {
  width: number
  height: number
}

export type DrawCommand =
  | { op: 'grid'; spacing: number; offsetX: number; offsetY: number; color: string }
  | {
      op: 'edge'
      from: Point
      to: Point
      /** Quadratic control point. Absent for a straight line. */
      control?: Point
      width: number
      alpha: number
      color: string
      arrows: 'none' | 'end' | 'both'
      arrowSize: number
      /** Opacity of the arrowheads, on top of `alpha`. */
      arrowAlpha: number
      /** Its arrows are drawn by `paintFlow`. */
      flows: boolean
      /** The relation's id, so a moving arrow keeps its place along it from frame to frame. */
      key?: string
    }
  | { op: 'edgeLabel'; at: Point; text: string; px: number; alpha: number; crowded?: boolean }
  | {
      op: 'node'
      at: Point
      radius: number
      stroke: number
      shape: string
      color: string
      alpha: number
      selected: boolean
      image: boolean
    }
  | {
      op: 'nodeLabel'
      at: Point
      text: string
      px: number
      alpha: number
      crowded?: boolean
      /** `main` is a hub, `selected` the selected node. They stand out from the rest. */
      rank: 'plain' | 'main' | 'selected'
    }

export type EdgeCommand = Extract<DrawCommand, { op: 'edge' }>

/** Colors are CSS variable names such as `--ink`, or `#rrggbb` values. `paint` resolves them at draw time. */
export function cssColor(value: string): string {
  if (isHexColor(value)) return value
  return isEntityColorToken(value) ? `--${value}` : '--ink-muted'
}

/** Builds screen-space draw commands. Nodes and edges are drawn in the order given. */
export function buildDrawPlan(input: PlanInput, view: Viewport, size: PlanSize): DrawCommand[] {
  const commands: DrawCommand[] = [
    {
      op: 'grid',
      spacing: GRID_SPACING,
      offsetX: mod(view.panX, GRID_SPACING),
      offsetY: mod(view.panY, GRID_SPACING),
      color: '--border',
    },
  ]
  const byId = new Map(input.nodes.map((node) => [node.id, node]))
  const sizes = screenSizes(view.zoom, input.display)
  const radius = sizes.radius
  const facts = factsOf(input.edges)
  const { slots } = facts
  const degree = input.degrees ?? facts.degree
  const arrowAlpha = arrowFade(view.zoom)
  const radiusOf = (id: string) => nodeRadius(radius, degree.get(id) ?? 0)
  const wanted = input.focusId === undefined ? (input.hoveredId ?? input.selectedId) : input.focusId
  // A focus that is filtered out must not dim the whole graph.
  const focusId = wanted !== null && byId.has(wanted) ? wanted : null
  const strength = input.focusStrength ?? 1
  const flowId = input.hoveredId ?? input.selectedId
  const lit = litNodeIds(focusId, input.edges)
  const fade = labelFade(view.zoom, input.display.labelFadeThreshold)

  const edgeCommands: DrawCommand[] = []
  const edgeLabels: Candidate[] = []
  // A big graph has thousands of relations of a few kinds.
  const kindTexts = new Map<string, { text: string; width: number }>()
  const kindText = (kind: string) => {
    let shown = kindTexts.get(kind)
    if (!shown) kindTexts.set(kind, (shown = cut(kind, sizes.edgeLabelPx, MAX_LABEL_EM)))
    return shown
  }
  for (const edge of input.edges) {
    const source = byId.get(edge.sourceId)
    const target = byId.get(edge.targetId)
    if (!source || !target || source.id === target.id) continue
    const from = toScreen(source, view)
    const to = toScreen(target, view)
    const slot = slots.get(edge.id) ?? { index: 0, count: 1 }
    const control = edge.sourceId < edge.targetId ? arcControl(from, to, slot) : arcControl(to, from, slot)
    if (!lineOnScreen(from, to, control, size)) continue
    const near = focusId !== null && (edge.sourceId === focusId || edge.targetId === focusId)
    // Quiet until one of its ends is in focus. A focus elsewhere can only make it quieter.
    const level = (quiet: number) => (near ? quiet + (1 - quiet) * strength : Math.min(quiet, edgeAlpha(edge, focusId, strength)))
    const alpha = level(QUIET_EDGE)
    const flows = input.flow === true && input.display.arrows && (edge.sourceId === flowId || edge.targetId === flowId)
    const [start, end] = control ? curvedEnds(from, to, control, radiusOf(source.id), radiusOf(target.id)) : trimToRim(from, to, radiusOf(source.id), radiusOf(target.id))
    edgeCommands.push({
      op: 'edge',
      from: start,
      to: end,
      control,
      width: sizes.edgeWidth,
      alpha,
      color: near ? '--ink-muted' : '--border-strong',
      arrows: arrowsFor(edge, input.display.arrows && (near || flows || arrowAlpha > 0)),
      arrowSize: near || flows ? Math.max(sizes.arrowSize, FOCUSED_ARROW_PX) : sizes.arrowSize,
      arrowAlpha: near ? 1 : arrowAlpha,
      flows,
      key: edge.id,
    })
    if (input.display.edgeLabels && (fade > 0 || near)) {
      const at = (t: number) => (control ? quadraticAt(from, control, to, t) : { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })
      if (nearScreen(at(0.5), size)) {
        const px = near ? Math.max(sizes.edgeLabelPx, FOCUSED_KIND_PX) : sizes.edgeLabelPx
        const { text, width } = near ? cut(edge.kind, px, MAX_LABEL_EM_FOCUSED) : kindText(edge.kind)
        const shown = near ? fade + (1 - fade) * strength : fade
        edgeLabels.push({
          rank: near ? 1 : 0,
          label: { op: 'edgeLabel', text, px, alpha: level(QUIET_KIND) * shown },
          fade: shown,
          width,
          spots: EDGE_LABEL_T.length,
          spot: (k) => at(EDGE_LABEL_T[k]),
        })
      }
    }
  }

  const nodeCommands: DrawCommand[] = []
  const nameLabels: Candidate[] = []
  for (const node of input.nodes) {
    const alpha = nodeAlpha(node.id, lit, strength)
    const at = toScreen(node, view)
    const r = radiusOf(node.id)
    nodeCommands.push({
      op: 'node',
      at,
      radius: r,
      stroke: sizes.nodeStroke,
      shape: node.shape,
      color: cssColor(node.color),
      alpha,
      selected: node.id === input.selectedId,
      image: input.display.showImages && node.hasImage,
    })
    const focused = node.id === input.hoveredId || node.id === input.selectedId
    const near = lit?.has(node.id) ?? false
    // Zoomed out, names go by importance: the busier a node, the longer its name stays.
    const scale = degreeScale(degree.get(node.id) ?? 0)
    const busy = scale >= BUSY_SCALE
    const zoomFade = labelFade(view.zoom, input.display.labelFadeThreshold / (NAME_STAYS * scale ** 2))
    const nameFade = focused ? 1 : near ? zoomFade + (1 - zoomFade) * strength : zoomFade
    if (nameFade > 0) {
      const own = busy ? sizes.labelPx * BUSY_NAME : sizes.labelPx
      const px = focused || busy || near ? Math.max(own, FOCUSED_LABEL_PX) : own
      const away = r + LABEL_SPACE + pillHeight(px) / 2
      if (nearScreen({ x: at.x, y: at.y + away }, size)) {
        const { text, width } = cut(node.name, px, focused ? MAX_LABEL_EM_FOCUSED : MAX_LABEL_EM)
        const side = pillWidth(width, px) / 2 + r + LABEL_SPACE
        nameLabels.push({
          rank: node.id === input.hoveredId ? 3 : node.id === input.selectedId ? 2 : near ? 1 : 0,
          forced: focused,
          owner: node.id,
          weight: degree.get(node.id) ?? 0,
          busy,
          label: { op: 'nodeLabel', text, px, alpha: alpha * nameFade, rank: node.id === input.selectedId ? 'selected' : busy ? 'main' : 'plain' },
          fade: nameFade,
          width,
          spots: NAME_SPOTS.length,
          spot: (k) => ({ x: at.x + NAME_SPOTS[k][0] * side, y: at.y + NAME_SPOTS[k][1] * away }),
        })
      }
    }
  }

  // Node names first, busiest nodes first, then edge names. A label tries its alternative spots
  // before giving up; one that still collides is faded, off the nodes if it can be, and comes to the front
  // when the pointer or the selection reaches it.
  const taken = new BoxGrid()
  input.nodes.forEach((node, i) => {
    const at = (nodeCommands[i] as Extract<DrawCommand, { op: 'node' }>).at
    if (nearScreen(at, size)) taken.add({ ...circleBox(at, radiusOf(node.id)), circleOf: node.id, dim: lit !== null && !lit.has(node.id) })
  })
  const names = placeLabels(nameLabels, taken)
  const kinds = placeLabels(edgeLabels, taken)

  return [
    ...commands,
    ...edgeCommands,
    ...nodeCommands.filter((command) => nearScreen((command as Extract<DrawCommand, { op: 'node' }>).at, size)),
    ...kinds.crowded,
    ...names.crowded,
    ...kinds.placed,
    ...names.placed,
  ]
}

type LabelCommand = Extract<DrawCommand, { op: 'nodeLabel' | 'edgeLabel' }>
/** `Omit` on each kind of label by itself, so each keeps its own fields. */
type Unplaced = LabelCommand extends infer L ? (L extends LabelCommand ? Omit<L, 'at'> : never) : never

interface Candidate {
  /** Higher ranks are placed first. */
  rank: number
  /** Placed even where there is no free spot. */
  forced?: boolean
  /** A node label ignores its own node's circle. */
  owner?: string
  weight?: number
  /** The name of a hub. Where there is no free spot it may cover other nodes, but no other name. */
  busy?: boolean
  label: Unplaced
  /** How far the zoom has faded it, without the dimming around a focus. */
  fade: number
  width: number
  /** Number of places where the label may go, and each of them, the preferred one first. */
  spots: number
  spot: (index: number) => Point
}

/** Positions along an edge to try. */
const EDGE_LABEL_T = [0.5, 0.38, 0.62, 0.28, 0.72]
/** Sides of a node to try: below, above, right, left. */
const NAME_SPOTS = [[0, 1], [0, -1], [1, 0], [-1, 0]]
/** Opacity of a label that has nowhere to go without covering another. */
const CROWDED_ALPHA = 0.4
/** Zoomed out, a crowded label that has faded this far is a haze that nobody can read. */
const LEGIBLE_ALPHA = 0.12

interface Box {
  /** Set on a node's circle: that node's own label may sit against it. */
  circleOf?: string
  /** A node outside the focus. Names inside the focus may cover it. */
  dim?: boolean
  x0: number
  y0: number
  x1: number
  y1: number
}

const LABEL_GAP = 2

function circleBox(at: Point, radius: number): Box {
  return { x0: at.x - radius, y0: at.y - radius, x1: at.x + radius, y1: at.y + radius }
}

/** Longest a label is drawn, in font heights. The selected or hovered node shows more. */
const MAX_LABEL_EM = 9
const MAX_LABEL_EM_FOCUSED = 24
/** The name of a hub, or of the selected or hovered node, stays readable at any zoom. */
const FOCUSED_LABEL_PX = 12
/** Size from which a node counts as a hub: about 15 links. */
const BUSY_SCALE = 1.5

/** Cuts text to `maxPx` wide with an ellipsis. Whole text when it fits. */
export function ellipsize(text: string, px: number, maxPx: number): string {
  if (approxTextWidth(text, px) <= maxPx) return text
  let out = ''
  for (const char of text) {
    if (approxTextWidth(out + char + '…', px) > maxPx) break
    out += char
  }
  return out + '…'
}

/** Width of a label in px without a canvas: CJK characters are as wide as the font is tall. */
export function approxTextWidth(text: string, px: number): number {
  let width = 0
  for (const char of text) width += (char.codePointAt(0) ?? 0) > 0x2e80 ? px : px * 0.6
  return width
}

function cut(name: string, px: number, em: number): { text: string; width: number } {
  const text = ellipsize(name, px, px * em)
  return { text, width: approxTextWidth(text, px) }
}

/** Outer size of the frame around a node's name. */
function pillHeight(px: number): number {
  return px * 1.5 + 2
}

function pillWidth(textWidth: number, px: number): number {
  return textWidth + px * 0.9 + 2
}

function labelBox({ label, width }: Candidate, at: Point): Box {
  const height = label.op === 'nodeLabel' ? pillHeight(label.px) : label.px + 5
  const half = label.op === 'nodeLabel' ? pillWidth(width, label.px) / 2 : width / 2 + 3
  return { x0: at.x - half, y0: at.y - height / 2, x1: at.x + half, y1: at.y + height / 2 }
}

function overlaps(a: Box, b: Box): boolean {
  return a.x0 < b.x1 + LABEL_GAP && b.x0 < a.x1 + LABEL_GAP && a.y0 < b.y1 + LABEL_GAP && b.y0 < a.y1 + LABEL_GAP
}

/** Boxes bucketed into square cells, so an overlap test looks only at its neighbours. */
export class BoxGrid {
  private static readonly CELL = 48
  private readonly cells = new Map<number, Box[]>()

  private static key(cx: number, cy: number): number {
    return (cx + 2048) * 8192 + (cy + 2048)
  }

  add(box: Box) {
    const c = BoxGrid.CELL
    for (let cx = Math.floor(box.x0 / c); cx <= Math.floor(box.x1 / c); cx++) {
      for (let cy = Math.floor(box.y0 / c); cy <= Math.floor(box.y1 / c); cy++) {
        const key = BoxGrid.key(cx, cy)
        const bucket = this.cells.get(key)
        if (bucket) bucket.push(box)
        else this.cells.set(key, [box])
      }
    }
  }

  /** Whether `box` overlaps a stored box that `ignore` does not excuse. */
  hits(box: Box, ignore: (other: Box) => boolean): boolean {
    const c = BoxGrid.CELL
    const pad = LABEL_GAP
    for (let cx = Math.floor((box.x0 - pad) / c); cx <= Math.floor((box.x1 + pad) / c); cx++) {
      for (let cy = Math.floor((box.y0 - pad) / c); cy <= Math.floor((box.y1 + pad) / c); cy++) {
        for (const other of this.cells.get(BoxGrid.key(cx, cy)) ?? []) {
          if (!ignore(other) && overlaps(box, other)) return true
        }
      }
    }
    return false
  }
}

/** Places candidates in priority order against `taken`, which grows with every label placed. */
export function placeLabels(candidates: Candidate[], taken: BoxGrid) {
  const ordered = candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort((a, b) => b.candidate.rank - a.candidate.rank || (b.candidate.weight ?? 0) - (a.candidate.weight ?? 0) || a.index - b.index)
  const placed: LabelCommand[] = []
  const crowded: LabelCommand[] = []
  const isCircle = (other: Box) => other.circleOf !== undefined
  const isName = (other: Box) => other.circleOf === undefined
  for (const { candidate } of ordered) {
    /** The first spot that touches nothing but what `ignore` excuses. */
    const free = (ignore: (other: Box) => boolean): Point | undefined => {
      for (let k = 0; k < candidate.spots; k++) {
        const at = candidate.spot(k)
        if (!taken.hits(labelBox(candidate, at), ignore)) return at
      }
    }
    const own = (other: Box) => other.circleOf !== undefined && (other.circleOf === candidate.owner || (other.dim === true && candidate.rank > 0))
    const at = free(own) ?? (candidate.busy ? free(isCircle) : undefined) ?? (candidate.forced ? candidate.spot(0) : undefined)
    if (at) {
      taken.add(labelBox(candidate, at))
      placed.push({ ...candidate.label, at } as LabelCommand)
      continue
    }
    if (candidate.fade * CROWDED_ALPHA < LEGIBLE_ALPHA) continue
    crowded.push({ ...candidate.label, at: free(isName) ?? candidate.spot(0), alpha: candidate.label.alpha * CROWDED_ALPHA, crowded: true } as LabelCommand)
  }
  // Drawn last wins the top: the highest priority goes on top.
  return { placed: placed.reverse(), crowded }
}

function quadraticAt(from: Point, control: Point, to: Point, t: number): Point {
  const u = 1 - t
  return { x: u * u * from.x + 2 * u * t * control.x + t * t * to.x, y: u * u * from.y + 2 * u * t * control.y + t * t * to.y }
}

/** Distance between neighboring parallel arcs, in screen pixels. */
export const ARC_STEP = 32

export interface ParallelSlot {
  index: number
  count: number
}

/** Edges between the same two entries, in either direction, share one slot list ordered by id. */
export function parallelSlots(edges: PlanEdge[]): Map<string, ParallelSlot> {
  const groups = new Map<string, PlanEdge[]>()
  for (const edge of edges) {
    if (edge.sourceId === edge.targetId) continue
    const key = [edge.sourceId, edge.targetId].sort().join('|')
    const group = groups.get(key)
    if (group) group.push(edge)
    else groups.set(key, [edge])
  }
  const slots = new Map<string, ParallelSlot>()
  for (const group of groups.values()) {
    group.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    group.forEach((edge, index) => slots.set(edge.id, { index, count: group.length }))
  }
  return slots
}

/**
 * Control point of the arc for one slot. The offset is symmetric around the straight line,
 * so a lone edge (or the middle of three) stays straight. `low` and `high` are the endpoints
 * ordered by id, which keeps opposite-direction pairs bending to the same side.
 */
export function arcControl(low: Point, high: Point, slot: ParallelSlot, step = ARC_STEP): Point | undefined {
  if (slot.count <= 1) return undefined
  const apex = (slot.index - (slot.count - 1) / 2) * step
  if (apex === 0) return undefined
  const length = Math.hypot(high.x - low.x, high.y - low.y) || 1
  const nx = -(high.y - low.y) / length
  const ny = (high.x - low.x) / length
  const mid = { x: (low.x + high.x) / 2, y: (low.y + high.y) / 2 }
  // A quadratic curve bulges halfway to its control point, so double the apex.
  return { x: mid.x + nx * apex * 2, y: mid.y + ny * apex * 2 }
}

export function quadraticMidpoint(from: Point, control: Point, to: Point): Point {
  return {
    x: 0.25 * from.x + 0.5 * control.x + 0.25 * to.x,
    y: 0.25 * from.y + 0.5 * control.y + 0.25 * to.y,
  }
}

/** Rim points for a curve: each end is trimmed along the tangent toward the control point. */
export function curvedEnds(from: Point, to: Point, control: Point, radius: number, radiusTo = radius): [Point, Point] {
  const [start] = trimToRim(from, control, radius)
  const [end] = trimToRim(to, control, radiusTo)
  return [start, end]
}

export function arrowsFor(edge: PlanEdge, arrows: boolean): 'none' | 'end' | 'both' {
  if (!arrows) return 'none'
  return edge.bidirectional ? 'both' : 'end'
}

/** Shortens a line so it starts and ends at the node rims instead of the centres. */
export function trimToRim(from: Point, to: Point, radius: number, radiusTo = radius): [Point, Point] {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  if (length <= radius + radiusTo) return [from, to]
  const ux = (to.x - from.x) / length
  const uy = (to.y - from.y) / length
  return [
    { x: from.x + ux * radius, y: from.y + uy * radius },
    { x: to.x - ux * radiusTo, y: to.y - uy * radiusTo },
  ]
}

function mod(value: number, step: number): number {
  return ((value % step) + step) % step
}

function nearScreen(p: Point, size: PlanSize): boolean {
  const margin = 200
  return p.x > -margin && p.y > -margin && p.x < size.width + margin && p.y < size.height + margin
}

/** A line can cross the view with both ends outside. A curve stays inside the box around its three points. */
function lineOnScreen(from: Point, to: Point, control: Point | undefined, size: PlanSize): boolean {
  const c = control ?? to
  return Math.max(from.x, to.x, c.x) > 0 && Math.max(from.y, to.y, c.y) > 0 && Math.min(from.x, to.x, c.x) < size.width && Math.min(from.y, to.y, c.y) < size.height
}

interface EdgeFacts {
  degree: Map<string, number>
  slots: Map<string, ParallelSlot>
}

const factsCache = new WeakMap<PlanEdge[], EdgeFacts>()

/** What depends on the edges alone, which stay the same while the nodes move. */
function factsOf(edges: PlanEdge[]): EdgeFacts {
  let facts = factsCache.get(edges)
  if (!facts) factsCache.set(edges, (facts = { degree: degreeMap(edges), slots: parallelSlots(edges) }))
  return facts
}

/** The plan in two layers: what lies under the moving arrows, and what lies over them. */
export function splitPlan(commands: DrawCommand[]): { back: DrawCommand[]; front: DrawCommand[] } {
  const isBack = (command: DrawCommand) => command.op === 'grid' || command.op === 'edge'
  return { back: commands.filter(isBack), front: commands.filter((command) => !isBack(command)) }
}

/** Screen pixels per second of a moving arrow, within the shortest and longest trip in seconds. */
const FLOW_SPEED = 140
const FLOW_MIN_S = 0.9
const FLOW_MAX_S = 2.6
/** Share of the trip over which the arrow appears, and over which it goes. */
const FLOW_FADE = 0.12

/** One arrow on each edge, on its way from the start of the relation to its end, again and again. */
/**
 * Where each moving arrow is along its relation, from 0 to 1, by relation key. Each frame moves an arrow by the
 * time since the last one over its trip time. A relation that grows or shrinks, as when a node is dragged or the
 * view zooms, then only changes the arrow's speed, and the arrow never jumps along it.
 */
export type FlowPhases = Map<string, number>

/** Moves the arrows on by `dt` seconds and draws them. `seconds` places an arrow the first time its relation appears. */
export function paintFlow(
  ctx: CanvasRenderingContext2D,
  edges: EdgeCommand[],
  seconds: number,
  size: PlanSize,
  resolveColor: (color: string) => string,
  phases: FlowPhases = new Map(),
  dt = 0,
): void {
  ctx.clearRect(0, 0, size.width, size.height)
  ctx.fillStyle = resolveColor('--accent')
  const seen = new Set<string>()
  for (const [index, edge] of edges.entries()) {
    const { from, to, control = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } } = edge
    const length = Math.hypot(control.x - from.x, control.y - from.y) + Math.hypot(to.x - control.x, to.y - control.y)
    const trip = Math.min(FLOW_MAX_S, Math.max(FLOW_MIN_S, length / FLOW_SPEED))
    const key = edge.key ?? String(index)
    seen.add(key)
    const before = phases.get(key)
    const t = before === undefined ? (seconds / trip) % 1 : (before + dt / trip) % 1
    phases.set(key, t)
    ctx.globalAlpha = edge.alpha * Math.min(1, t / FLOW_FADE, (1 - t) / FLOW_FADE)
    ctx.beginPath()
    flowHead(ctx, from, control, to, t, edge.arrowSize * 1.3)
    if (edge.arrows === 'both') flowHead(ctx, to, control, from, t, edge.arrowSize * 1.3)
    ctx.fill()
  }
  for (const key of phases.keys()) if (!seen.has(key)) phases.delete(key)
}

function flowHead(ctx: CanvasRenderingContext2D, from: Point, control: Point, to: Point, t: number, size: number) {
  const dx = (1 - t) * (control.x - from.x) + t * (to.x - control.x)
  const dy = (1 - t) * (control.y - from.y) + t * (to.y - control.y)
  arrowHead(ctx, quadraticAt(from, control, to, t), Math.atan2(dy, dx), size)
}

/** Draws a plan. `resolveColor` turns a CSS variable name into a concrete color at draw time. */
export function paint(
  ctx: CanvasRenderingContext2D,
  commands: DrawCommand[],
  size: PlanSize,
  resolveColor: (color: string) => string,
): void {
  // Reading a CSS variable is slow, and a big graph asks for the same few colors thousands of times.
  const colors = new Map<string, string>()
  const resolve = (color: string) => {
    let value = colors.get(color)
    if (value === undefined) colors.set(color, (value = resolveColor(color)))
    return value
  }
  // A color of the user's own can be close to the background. The markers in the lists get an outline then too.
  const outlines = new Map<string, boolean>()
  const outlined = (color: string) => {
    let value = outlines.get(color)
    if (value === undefined) outlines.set(color, (value = isHexColor(color) && needsContrastOutline(color, [resolve('--surface-0'), resolve('--surface-1')])))
    return value
  }
  ctx.clearRect(0, 0, size.width, size.height)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  // The browser parses the font again at every assignment, and a big graph has thousands of labels.
  let font = ''
  const useFont = (next: string) => {
    if (next !== font) ctx.font = font = next
  }
  for (const command of commands) {
    ctx.globalAlpha = command.op === 'grid' ? 1 : command.alpha
    switch (command.op) {
      case 'grid':
        paintGrid(ctx, command, size, resolve)
        break
      case 'edge':
        paintEdge(ctx, command, resolve)
        break
      case 'node':
        paintNode(ctx, command, resolve, outlined(command.color))
        break
      case 'edgeLabel':
        useFont(`${command.px}px ui-monospace, monospace`)
        paintLabel(ctx, command, resolve)
        break
      case 'nodeLabel':
        useFont(`${command.rank === 'plain' ? '' : '600 '}${command.px}px sans-serif`)
        paintLabel(ctx, command, resolve)
        break
    }
  }
}

function paintGrid(
  ctx: CanvasRenderingContext2D,
  command: Extract<DrawCommand, { op: 'grid' }>,
  size: PlanSize,
  resolve: (color: string) => string,
) {
  ctx.fillStyle = resolve(command.color)
  ctx.beginPath()
  for (let x = command.offsetX; x < size.width; x += command.spacing) {
    for (let y = command.offsetY; y < size.height; y += command.spacing) {
      ctx.rect(x, y, 1, 1)
    }
  }
  ctx.fill()
}

/** One stroke per edge: thousands of crossing lines in one path take the browser several times as long. */
function paintEdge(ctx: CanvasRenderingContext2D, command: EdgeCommand, resolve: (c: string) => string) {
  const { from, to, control, arrows, arrowSize } = command
  ctx.strokeStyle = resolve(command.color)
  ctx.lineWidth = command.width
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  if (control) ctx.quadraticCurveTo(control.x, control.y, to.x, to.y)
  else ctx.lineTo(to.x, to.y)
  ctx.stroke()
  if (arrows === 'none' || command.flows) return
  ctx.globalAlpha = command.alpha * command.arrowAlpha
  ctx.fillStyle = resolve(command.color)
  ctx.beginPath()
  arrowHead(ctx, to, Math.atan2(to.y - (control ?? from).y, to.x - (control ?? from).x), arrowSize)
  if (arrows === 'both') arrowHead(ctx, from, Math.atan2(from.y - (control ?? to).y, from.x - (control ?? to).x), arrowSize)
  ctx.fill()
}

function arrowHead(ctx: CanvasRenderingContext2D, tip: Point, angle: number, size: number) {
  ctx.moveTo(tip.x, tip.y)
  ctx.lineTo(tip.x - size * Math.cos(angle - 0.4), tip.y - size * Math.sin(angle - 0.4))
  ctx.lineTo(tip.x - size * Math.cos(angle + 0.4), tip.y - size * Math.sin(angle + 0.4))
  ctx.closePath()
}

function paintNode(ctx: CanvasRenderingContext2D, command: Extract<DrawCommand, { op: 'node' }>, resolve: (c: string) => string, outlined: boolean) {
  const { at, radius } = command
  if (command.selected) {
    ctx.lineWidth = command.stroke
    ctx.strokeStyle = resolve('--focus-ring')
    ctx.beginPath()
    ctx.arc(at.x, at.y, radius + 3, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.fillStyle = resolve(command.color)
  tracePath(ctx, command.shape, at, radius)
  ctx.fill()
  if (outlined) {
    ctx.lineWidth = 1
    ctx.strokeStyle = resolve('--ink')
    ctx.stroke()
  }
  if (command.image) paintImageGlyph(ctx, at, radius, resolve)
}

/** Shapes of about equal area for the same `radius`, so none of them looks bigger than the others. */
const SHAPE_SCALE: Record<string, number> = { diamond: 1.2, triangle: 1.2, hexagon: 1.08, 'rounded-square': 0.88 }

function tracePath(ctx: CanvasRenderingContext2D, shape: string, c: Point, radius: number) {
  const r = radius * (SHAPE_SCALE[shape] ?? 1)
  ctx.beginPath()
  if (shape === 'diamond') {
    ctx.moveTo(c.x, c.y - r)
    ctx.lineTo(c.x + r, c.y)
    ctx.lineTo(c.x, c.y + r)
    ctx.lineTo(c.x - r, c.y)
  } else if (shape === 'triangle') {
    ctx.moveTo(c.x, c.y - r)
    ctx.lineTo(c.x + r, c.y + r * 0.8)
    ctx.lineTo(c.x - r, c.y + r * 0.8)
  } else if (shape === 'hexagon') {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i
      const px = c.x + r * Math.cos(a)
      const py = c.y + r * Math.sin(a)
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
  } else if (shape === 'rounded-square') {
    ctx.rect(c.x - r, c.y - r, r * 2, r * 2)
  } else {
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2)
  }
  ctx.closePath()
}

function paintImageGlyph(ctx: CanvasRenderingContext2D, at: Point, radius: number, resolve: (c: string) => string) {
  const w = radius * 0.5
  ctx.strokeStyle = resolve('--surface-1')
  ctx.lineWidth = 1
  ctx.strokeRect(at.x - w / 2, at.y - w / 2 - 1, w, w)
}

/** A node's name stands in a frame, a relation's name breaks its line. A crowded one is only text, so it covers nothing. */
function paintLabel(ctx: CanvasRenderingContext2D, command: LabelCommand, resolve: (c: string) => string) {
  const { text, at, px } = command
  if (!command.crowded) {
    const width = ctx.measureText(text).width
    if (command.op === 'edgeLabel') {
      ctx.fillStyle = resolve('--surface-1')
      ctx.fillRect(at.x - width / 2 - 3, at.y - (px + 5) / 2, width + 6, px + 5)
    } else {
      const [w, h] = [pillWidth(width, px), pillHeight(px)]
      ctx.beginPath()
      ctx.roundRect(at.x - w / 2, at.y - h / 2, w, h, h * 0.28)
      ctx.fillStyle = resolve(command.rank === 'selected' ? '--accent-tint' : '--surface-2')
      ctx.fill()
      ctx.lineWidth = command.rank === 'selected' ? 1.5 : 1
      ctx.strokeStyle = resolve(PILL_BORDER[command.rank])
      ctx.stroke()
    }
  }
  ctx.fillStyle = resolve('--ink')
  ctx.fillText(text, at.x, at.y)
}

const PILL_BORDER = { plain: '--border', main: '--border-strong', selected: '--focus-ring' }
