import type { GraphDisplay } from '@/api/graph'

const BASE_RADIUS = 14
const BASE_LABEL_PX = 12
const BASE_EDGE_PX = 1.25
const BASE_NODE_STROKE_PX = 2
const BASE_EDGE_LABEL_PX = 11
const BASE_ARROW_PX = 6

/** Screen-pixel limits. Small labels and strokes stay visible, large nodes do not fill the canvas. */
export const LIMITS = {
  label: { min: 8, max: 28 },
  stroke: { min: 0.5, max: 6 },
  radius: { min: 1.5, max: 60 },
  edgeLabel: { min: 7, max: 22 },
  arrow: { min: 3, max: 24 },
}

export function clampPx(value: number, limits: { min: number; max: number }): number {
  return Math.min(limits.max, Math.max(limits.min, value))
}

export interface ScreenSizes {
  radius: number
  labelPx: number
  edgeWidth: number
  nodeStroke: number
  edgeLabelPx: number
  arrowSize: number
}

/**
 * Sizes grow with the square root of the zoom: zoomed out the nodes stay visible and apart, zoomed in
 * they leave room between them. Each is held inside its pixel limits.
 */
export function screenSizes(zoom: number, display: Pick<GraphDisplay, 'nodeSize' | 'linkWidth'>): ScreenSizes {
  const k = Math.sqrt(zoom)
  return {
    radius: clampPx(BASE_RADIUS * display.nodeSize * k, LIMITS.radius),
    labelPx: clampPx(BASE_LABEL_PX * k, LIMITS.label),
    edgeWidth: clampPx(BASE_EDGE_PX * display.linkWidth * k, LIMITS.stroke),
    nodeStroke: clampPx(BASE_NODE_STROKE_PX * k, LIMITS.stroke),
    edgeLabelPx: clampPx(BASE_EDGE_LABEL_PX * k, LIMITS.edgeLabel),
    arrowSize: clampPx((BASE_ARROW_PX + 2 * BASE_EDGE_PX * display.linkWidth) * k, LIMITS.arrow),
  }
}

/** Arrowheads come in between 30% and 80% zoom. Further out they are only specks. */
export function arrowFade(zoom: number): number {
  return Math.min(1, Math.max(0, (zoom - 0.3) * 2))
}

/**
 * How much bigger a node is drawn for its number of links. Nodes with up to three links keep the
 * base size, then it grows a quarter per doubling, to twice the base at about 60 links.
 */
export function degreeScale(degree: number): number {
  return Math.min(2, 1 + 0.25 * Math.max(0, Math.log2(degree + 1) - 2))
}

/** Links per node id. A link to a missing node still counts; a link to itself counts once. */
export function degreeMap(edges: { sourceId: string; targetId: string }[]): Map<string, number> {
  const degree = new Map<string, number>()
  for (const edge of edges) {
    degree.set(edge.sourceId, (degree.get(edge.sourceId) ?? 0) + 1)
    if (edge.targetId !== edge.sourceId) degree.set(edge.targetId, (degree.get(edge.targetId) ?? 0) + 1)
  }
  return degree
}

/** Screen radius of one node: the base radius grown by its links, inside the same pixel limits. */
export function nodeRadius(baseRadius: number, degree: number): number {
  return clampPx(baseRadius * degreeScale(degree), LIMITS.radius)
}
