export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface PopupPlace {
  left: number
  top: number
  /** Whether it opened above the anchor. */
  above: boolean
}

const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(value, hi))

/** The window as a box, the view popups stay inside. */
export const windowBox = (): Box => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight })

/** The part of the window where `el`'s ancestors let a popup inside them show: each one that clips cuts it down. */
export function visibleBox(el: Element): Box {
  let box = windowBox()
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent)
    if (overflowX === 'visible' && overflowY === 'visible') continue
    const r = parent.getBoundingClientRect()
    box = { left: Math.max(box.left, r.left), top: Math.max(box.top, r.top), right: Math.min(box.right, r.right), bottom: Math.min(box.bottom, r.bottom) }
  }
  return box
}

/**
 * Where a popup goes beside its anchor, a box or a point: below it, starting at its left edge. It opens above when the
 * top has more room than the bottom and the bottom is too short, ends at the anchor's right edge when the left edge
 * leaves no room, and stays `edge` px inside the view. Shared by menus, panels and tips. `align: 'end'` swaps the
 * sides: it ends at the anchor's right edge unless that leaves no room.
 */
export function placePopup(
  anchor: Box,
  size: { width: number; height: number },
  view: Box,
  gap = 0,
  edge = 4,
  align: 'start' | 'end' = 'start',
): PopupPlace {
  const start = anchor.left
  const end = anchor.right - size.width
  let left = align === 'start' ? start : end
  if (align === 'start' && start + size.width > view.right - edge) left = end
  if (align === 'end' && end < view.left + edge) left = start
  left = clamp(left, view.left + edge, view.right - edge - size.width)

  const below = anchor.bottom + gap
  const roomBelow = view.bottom - edge - below
  const roomAbove = anchor.top - gap - (view.top + edge)
  const above = size.height > roomBelow && roomAbove > roomBelow
  const top = clamp(above ? anchor.top - gap - size.height : below, view.top + edge, view.bottom - edge - size.height)
  return { left, top, above }
}
