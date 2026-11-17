export interface AxisView {
  start: number
  pxPerUnit: number
}
export interface TierItem {
  at: number
  width: number
}
export interface Peak {
  at: number
  height: number
}

export function pxAt(_at: number, _view: AxisView): number {
  return NaN
}
export function unitAt(_px: number, _view: AxisView): number {
  return NaN
}
export function estimateNameWidth(_name: string, _fontPx = 13): number {
  return -1
}
export function assignTiers(_items: readonly TierItem[], _view: AxisView, _gap = 8): number[] {
  return []
}
export function pulsePoints(_peak: Peak, _view: AxisView, _base: number, _spread = 9): [number, number][] {
  return []
}
