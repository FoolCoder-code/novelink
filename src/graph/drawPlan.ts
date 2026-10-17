import type { GraphDisplay } from '@/api/graph'
import { isEntityColorToken, isHexColor } from '@/db/entityVisual'
import { edgeAlpha, litNodeIds, nodeAlpha } from './emphasis'
import { labelFade, toScreen, type Viewport } from './viewport'
import type { Point } from './layout'

export const GRID_SPACING = 16
const BASE_RADIUS = 22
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
      width: number
      alpha: number
      color: string
      arrows: 'none' | 'end' | 'both'
    }
  | { op: 'edgeLabel'; at: Point; text: string; alpha: number }
  | {
      op: 'node'
      at: Point
      radius: number
      shape: string
      color: string
      alpha: number
      selected: boolean
      image: boolean
    }
  | { op: 'nodeLabel'; at: Point; text: string; alpha: number }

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
  const radius = BASE_RADIUS * input.display.nodeSize
  const lit = litNodeIds(input.selectedId, input.edges.filter((edge) => byId.has(edge.sourceId) && byId.has(edge.targetId)))
  const fade = labelFade(view.zoom, input.display.labelFadeThreshold)

  const edgeCommands: DrawCommand[] = []
  const labelCommands: DrawCommand[] = []
  for (const edge of input.edges) {
    const source = byId.get(edge.sourceId)
    const target = byId.get(edge.targetId)
    if (!source || !target) continue
    const alpha = edgeAlpha(edge, input.selectedId)
    const from = toScreen(source, view)
    const to = toScreen(target, view)
    const [start, end] = trimToRim(from, to, radius)
    edgeCommands.push({
      op: 'edge',
      from: start,
      to: end,
      width: 1.5 * input.display.linkWidth,
      alpha,
      color: '--border-strong',
      arrows: arrowsFor(edge, input.display.arrows),
    })
    if (input.display.edgeLabels && fade > 0 && alpha > 0) {
      labelCommands.push({
        op: 'edgeLabel',
        at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
        text: edge.kind,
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
        alpha: alpha * fade,
      })
    }
  }

  return [...commands, ...edgeCommands, ...nodeCommands, ...labelCommands, ...nameCommands].filter((command) =>
    isOnScreen(command, size),
  )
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
        paintTag(ctx, command.text, command.at, command.alpha, '11px ui-monospace, monospace', resolve)
        break
      case 'node':
        paintNode(ctx, command, resolve)
        break
      case 'nodeLabel':
        paintTag(ctx, command.text, command.at, command.alpha, '12px sans-serif', resolve)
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
  ctx.save()
  ctx.globalAlpha = command.alpha
  ctx.strokeStyle = resolve(command.color)
  ctx.lineWidth = command.width
  ctx.beginPath()
  ctx.moveTo(command.from.x, command.from.y)
  ctx.lineTo(command.to.x, command.to.y)
  ctx.stroke()
  const angle = Math.atan2(command.to.y - command.from.y, command.to.x - command.from.x)
  if (command.arrows === 'end' || command.arrows === 'both') arrowHead(ctx, command.to, angle, command.width, ctx.strokeStyle)
  if (command.arrows === 'both') arrowHead(ctx, command.from, angle + Math.PI, command.width, ctx.strokeStyle)
  ctx.restore()
}

function arrowHead(ctx: CanvasRenderingContext2D, tip: Point, angle: number, width: number, color: string | CanvasGradient | CanvasPattern) {
  const size = 6 + width * 2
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
    ctx.lineWidth = 2
    ctx.strokeStyle = resolve('--focus-ring')
    ctx.beginPath()
    ctx.arc(at.x, at.y, radius + 3, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.lineWidth = 2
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
  resolve: (c: string) => string,
) {
  ctx.save()
  ctx.font = font
  ctx.globalAlpha = alpha
  const width = ctx.measureText(text).width
  ctx.fillStyle = resolve('--surface-1')
  ctx.fillRect(at.x - width / 2 - 3, at.y - 8, width + 6, 16)
  ctx.fillStyle = resolve('--ink')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, at.x, at.y)
  ctx.restore()
}
