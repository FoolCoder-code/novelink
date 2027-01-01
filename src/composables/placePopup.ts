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

/**
 * Where a popup goes beside its anchor, a box or a point: below it, starting at its left edge. It opens above when the
 * top has more room than the bottom and the bottom is too short, ends at the anchor's right edge when the left edge
 * leaves no room, and stays `edge` px inside the view. Shared by menus, panels and tips.
 */
export function placePopup(anchor: Box, size: { width: number; height: number }, view: Box, gap = 0, edge = 4): PopupPlace {
  let left = anchor.left
  if (left + size.width > view.right - edge) left = anchor.right - size.width
  left = clamp(left, view.left + edge, view.right - edge - size.width)

  const below = anchor.bottom + gap
  const roomBelow = view.bottom - edge - below
  const roomAbove = anchor.top - gap - (view.top + edge)
  const above = size.height > roomBelow && roomAbove > roomBelow
  const top = clamp(above ? anchor.top - gap - size.height : below, view.top + edge, view.bottom - edge - size.height)
  return { left, top, above }
}
