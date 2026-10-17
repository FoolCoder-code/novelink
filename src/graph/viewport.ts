import type { Point } from './layout'

export interface Viewport {
  zoom: number
  panX: number
  panY: number
}

export const MIN_ZOOM = 0.2
export const MAX_ZOOM = 4
const FIT_MAX_ZOOM = 1.5
const FIT_MARGIN = 64

export const DEFAULT_VIEWPORT: Viewport = { zoom: 1, panX: 0, panY: 0 }

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

export function toScreen(point: Point, view: Viewport): Point {
  return { x: point.x * view.zoom + view.panX, y: point.y * view.zoom + view.panY }
}

export function toWorld(point: Point, view: Viewport): Point {
  return { x: (point.x - view.panX) / view.zoom, y: (point.y - view.panY) / view.zoom }
}

/** Zooms by `factor` while keeping the screen point `anchor` under the cursor. */
export function zoomAt(view: Viewport, factor: number, anchor: Point): Viewport {
  const zoom = clampZoom(view.zoom * factor)
  const ratio = zoom / view.zoom
  return {
    zoom,
    panX: anchor.x - (anchor.x - view.panX) * ratio,
    panY: anchor.y - (anchor.y - view.panY) * ratio,
  }
}

/** Centers the points in a `width` by `height` viewport. With no points, the origin sits at the centre. */
export function fitView(points: Point[], width: number, height: number): Viewport {
  if (points.length === 0) return { zoom: 1, panX: width / 2, panY: height / 2 }
  const minX = Math.min(...points.map((p) => p.x))
  const maxX = Math.max(...points.map((p) => p.x))
  const minY = Math.min(...points.map((p) => p.y))
  const maxY = Math.max(...points.map((p) => p.y))
  const spanX = Math.max(maxX - minX, 1)
  const spanY = Math.max(maxY - minY, 1)
  const fitX = (width - FIT_MARGIN * 2) / spanX
  const fitY = (height - FIT_MARGIN * 2) / spanY
  const zoom = Math.min(FIT_MAX_ZOOM, clampZoom(Math.min(fitX, fitY)))
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  return { zoom, panX: width / 2 - centerX * zoom, panY: height / 2 - centerY * zoom }
}

/** 1 at or above the threshold, falling to 0 over the 0.25 zoom steps below it. */
export function labelFade(zoom: number, threshold: number): number {
  const fade = (zoom - threshold) / 0.25 + 1
  return Math.min(1, Math.max(0, fade))
}

export interface HitTarget {
  id: string
  x: number
  y: number
  radius: number
}

/** The topmost target under the screen point. Targets later in the list are drawn on top. */
export function hitTest(targets: HitTarget[], screen: Point, view: Viewport): string | null {
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i]
    const at = toScreen(target, view)
    if (Math.hypot(at.x - screen.x, at.y - screen.y) <= target.radius + 4) return target.id
  }
  return null
}
