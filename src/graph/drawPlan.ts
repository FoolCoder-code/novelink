import type { GraphDisplay } from '@/api/graph'
import { isEntityColorToken, isHexColor } from '@/db/entityVisual'
import { edgeAlpha, litNodeIds, nodeAlpha } from './emphasis'
import { screenSizes } from './scale'
import { labelFade, toScreen, type Viewport } from './viewport'
import type { Point } from './layout'

export const GRID_SPACING = 16
const LABEL_OFFSET = 14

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
    }
  | { op: 'edgeLabel'; at: Point; text: string; px: number; alpha: number }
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
  | { op: 'nodeLabel'; at: Point; text: string; px: number; alpha: number }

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
  const lit = litNodeIds(input.selectedId, input.edges.filter((edge) => byId.has(edge.sourceId) && byId.has(edge.targetId)))
  const fade = labelFade(view.zoom, input.display.labelFadeThreshold)

  const edgeCommands: DrawCommand[] = []
  const labelCommands: DrawCommand[] = []
  const slots = parallelSlots(input.edges.filter((edge) => byId.has(edge.sourceId) && byId.has(edge.targetId)))
  for (const edge of input.edges) {
    const source = byId.get(edge.sourceId)
    const target = byId.get(edge.targetId)
    if (!source || !target || source.id === target.id) continue
    const alpha = edgeAlpha(edge, input.selectedId)
    const from = toScreen(source, view)
    const to = toScreen(target, view)
    const slot = slots.get(edge.id) ?? { index: 0, count: 1 }
    const [lowId, highId] = [edge.sourceId, edge.targetId].sort()
    const control = arcControl(toScreen(byId.get(lowId)!, view), toScreen(byId.get(highId)!, view), slot)
    const [start, end] = control ? curvedEnds(from, to, control, radius) : trimToRim(from, to, radius)
    edgeCommands.push({
      op: 'edge',
      from: start,
      to: end,
      control,
      width: sizes.edgeWidth,
      alpha,
      color: '--border-strong',
      arrows: arrowsFor(edge, input.display.arrows),
      arrowSize: sizes.arrowSize,
    })
    if (input.display.edgeLabels && fade > 0 && alpha > 0) {
      labelCommands.push({
        op: 'edgeLabel',
        at: control ? quadraticMidpoint(from, control, to) : { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
        text: edge.kind,
        px: sizes.edgeLabelPx,
        alpha: alpha * fade,
      })
    }
  }

  const nodeCommands: DrawCommand[] = []
  const nameCommands: DrawCommand[] = []
  for (const node of input.nodes) {
    const alpha = nodeAlpha(node.id, lit)
    const at = toScreen(node, view)
    nodeCommands.push({
      op: 'node',
      at,
      radius,
      stroke: sizes.nodeStroke,
      shape: node.shape,
      color: cssColor(node.color),
      alpha,
      selected: node.id === input.selectedId,
      image: input.display.showImages && node.hasImage,
    })
    if (fade > 0) {
      nameCommands.push({
        op: 'nodeLabel',
        at: { x: at.x, y: at.y + radius + LABEL_OFFSET },
        text: node.name,
        px: sizes.labelPx,
        alpha: alpha * fade,
      })
    }
  }

  return [...commands, ...edgeCommands, ...nodeCommands, ...labelCommands, ...nameCommands].filter((command) =>
    isOnScreen(command, size),
  )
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
export function curvedEnds(from: Point, to: Point, control: Point, radius: number): [Point, Point] {
  const [start] = trimToRim(from, control, radius)
  const [end] = trimToRim(to, control, radius)
  return [start, end]
}

export function arrowsFor(edge: PlanEdge, arrows: boolean): 'none' | 'end' | 'both' {
  if (!arrows) return 'none'
  return edge.bidirectional ? 'both' : 'end'
}

/** Shortens a line so it starts and ends at the node rims instead of the centres. */
export function trimToRim(from: Point, to: Point, radius: number): [Point, Point] {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  if (length <= radius * 2) return [from, to]
  const ux = (to.x - from.x) / length
  const uy = (to.y - from.y) / length
  return [
    { x: from.x + ux * radius, y: from.y + uy * radius },
    { x: to.x - ux * radius, y: to.y - uy * radius },
  ]
}

function mod(value: number, step: number): number {
  return ((value % step) + step) % step
}

function isOnScreen(command: DrawCommand, size: PlanSize): boolean {
  const margin = 200
  const inside = (p: Point) => p.x > -margin && p.y > -margin && p.x < size.width + margin && p.y < size.height + margin
  switch (command.op) {
    case 'grid':
      return true
    case 'edge':
      return inside(command.from) || inside(command.to)
    default:
      return inside(command.at)
  }
}

/** Draws a plan. `resolve` turns a CSS variable name into a concrete color at draw time. */
export function paint(
  ctx: CanvasRenderingContext2D,
  commands: DrawCommand[],
  size: PlanSize,
  resolve: (color: string) => string,
): void {
  ctx.clearRect(0, 0, size.width, size.height)
  ctx.font = '12px sans-serif'
  for (const command of commands) {
    switch (command.op) {
      case 'grid':
        paintGrid(ctx, command, size, resolve)
        break
      case 'edge':
        paintEdge(ctx, command, resolve)
        break
      case 'edgeLabel':
        paintTag(ctx, command.text, command.at, command.alpha, `${command.px}px ui-monospace, monospace`, command.px + 5, resolve)
        break
      case 'node':
        paintNode(ctx, command, resolve)
        break
      case 'nodeLabel':
        paintTag(ctx, command.text, command.at, command.alpha, `${command.px}px sans-serif`, command.px + 4, resolve)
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
  for (let x = command.offsetX; x < size.width; x += command.spacing) {
    for (let y = command.offsetY; y < size.height; y += command.spacing) {
      ctx.fillRect(x, y, 1, 1)
    }
  }
}

function paintEdge(ctx: CanvasRenderingContext2D, command: Extract<DrawCommand, { op: 'edge' }>, resolve: (c: string) => string) {
  const { from, to, control } = command
  ctx.save()
  ctx.globalAlpha = command.alpha
  ctx.strokeStyle = resolve(command.color)
  ctx.lineWidth = command.width
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  if (control) ctx.quadraticCurveTo(control.x, control.y, to.x, to.y)
  else ctx.lineTo(to.x, to.y)
  ctx.stroke()
  const headAngle = Math.atan2(to.y - (control ?? from).y, to.x - (control ?? from).x)
  const tailAngle = Math.atan2(from.y - (control ?? to).y, from.x - (control ?? to).x)
  if (command.arrows === 'end' || command.arrows === 'both') arrowHead(ctx, to, headAngle, command.arrowSize, ctx.strokeStyle)
  if (command.arrows === 'both') arrowHead(ctx, from, tailAngle, command.arrowSize, ctx.strokeStyle)
  ctx.restore()
}

function arrowHead(ctx: CanvasRenderingContext2D, tip: Point, angle: number, size: number, color: string | CanvasGradient | CanvasPattern) {
  ctx.beginPath()
  ctx.moveTo(tip.x, tip.y)
  ctx.lineTo(tip.x - size * Math.cos(angle - 0.4), tip.y - size * Math.sin(angle - 0.4))
  ctx.lineTo(tip.x - size * Math.cos(angle + 0.4), tip.y - size * Math.sin(angle + 0.4))
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

function paintNode(ctx: CanvasRenderingContext2D, command: Extract<DrawCommand, { op: 'node' }>, resolve: (c: string) => string) {
  const { at, radius } = command
  ctx.save()
  ctx.globalAlpha = command.alpha
  ctx.fillStyle = resolve('--surface-3')
  ctx.beginPath()
  ctx.arc(at.x, at.y, radius, 0, Math.PI * 2)
  ctx.fill()
  if (command.selected) {
    ctx.lineWidth = command.stroke
    ctx.strokeStyle = resolve('--focus-ring')
    ctx.beginPath()
    ctx.arc(at.x, at.y, radius + 3, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.lineWidth = command.stroke
  ctx.strokeStyle = resolve(command.color)
  ctx.stroke()
  ctx.fillStyle = resolve(command.color)
  tracePath(ctx, command.shape, at, radius * 0.36)
  ctx.fill()
  if (command.image) paintImageGlyph(ctx, at, radius, resolve)
  ctx.restore()
}

function tracePath(ctx: CanvasRenderingContext2D, shape: string, c: Point, r: number) {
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
  ctx.strokeStyle = resolve('--ink-muted')
  ctx.lineWidth = 1
  ctx.strokeRect(at.x - w / 2, at.y - w / 2 - 1, w, w)
}

function paintTag(
  ctx: CanvasRenderingContext2D,
  text: string,
  at: Point,
  alpha: number,
  font: string,
  boxHeight: number,
  resolve: (c: string) => string,
) {
  ctx.save()
  ctx.font = font
  ctx.globalAlpha = alpha
  const width = ctx.measureText(text).width
  ctx.fillStyle = resolve('--surface-1')
  ctx.fillRect(at.x - width / 2 - 3, at.y - boxHeight / 2, width + 6, boxHeight)
  ctx.fillStyle = resolve('--ink')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, at.x, at.y)
  ctx.restore()
}
