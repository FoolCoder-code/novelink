import type { GraphDisplay } from '@/api/graph'

const BASE_RADIUS = 22
const BASE_LABEL_PX = 12
const BASE_EDGE_PX = 1.5
const BASE_NODE_STROKE_PX = 2
const BASE_EDGE_LABEL_PX = 11
const BASE_ARROW_PX = 6

/** Screen-pixel limits. Small labels and strokes stay visible, large nodes do not fill the canvas. */
export const LIMITS = {
  label: { min: 8, max: 28 },
  stroke: { min: 0.5, max: 6 },
  radius: { min: 3, max: 60 },
  edgeLabel: { min: 7, max: 22 },
  arrow: { min: 4, max: 24 },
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

/** World sizes times the zoom, each held inside its pixel limits. */
export function screenSizes(zoom: number, display: Pick<GraphDisplay, 'nodeSize' | 'linkWidth'>): ScreenSizes {
  return {
    radius: clampPx(BASE_RADIUS * display.nodeSize * zoom, LIMITS.radius),
    labelPx: clampPx(BASE_LABEL_PX * zoom, LIMITS.label),
    edgeWidth: clampPx(BASE_EDGE_PX * display.linkWidth * zoom, LIMITS.stroke),
    nodeStroke: clampPx(BASE_NODE_STROKE_PX * zoom, LIMITS.stroke),
    edgeLabelPx: clampPx(BASE_EDGE_LABEL_PX * zoom, LIMITS.edgeLabel),
    arrowSize: clampPx((BASE_ARROW_PX + 2 * BASE_EDGE_PX * display.linkWidth) * zoom, LIMITS.arrow),
  }
}
