export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export function placePopup(_anchor: Box, _size: { width: number; height: number }, _view: Box, _gap = 0, _edge = 4) {
  return { left: 0, top: 0, above: false }
}
