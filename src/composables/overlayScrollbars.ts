/** Where a popup is sampled for the boxes under it: its corners, edge midpoints and centre, just inside. */
const SAMPLES = [0.05, 0.5, 0.95]

/** A box that scrolls, with a scrollbar that takes no room: an overlay scrollbar, as on Linux. */
function hasOverlayScrollbar(el: HTMLElement): boolean {
  const style = getComputedStyle(el)
  const down = /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight
  const across = /(auto|scroll)/.test(style.overflowX) && el.scrollWidth > el.clientWidth
  if (!down && !across) return false
  const sideRoom = el.offsetWidth - el.clientWidth - parseFloat(style.borderLeftWidth || '0') - parseFloat(style.borderRightWidth || '0')
  const footRoom = el.offsetHeight - el.clientHeight - parseFloat(style.borderTopWidth || '0') - parseFloat(style.borderBottomWidth || '0')
  return (!down || sideRoom <= 0) && (!across || footRoom <= 0)
}

/**
 * WebKitGTK paints an overlay scrollbar above every other layer, a popup on the body too. While the popup is open,
 * the boxes under it hide theirs. Only scrollbars that take no room are hidden, so nothing moves.
 * Returns what gives them back.
 */
export function hideOverlayScrollbarsUnder(popup: HTMLElement): () => void {
  const r = popup.getBoundingClientRect()
  const found = new Set<HTMLElement>()
  for (const fx of SAMPLES) {
    for (const fy of SAMPLES) {
      for (const hit of document.elementsFromPoint(r.left + r.width * fx, r.top + r.height * fy)) {
        for (let el = hit as HTMLElement | null; el && el !== document.documentElement; el = el.parentElement) {
          if (!popup.contains(el) && !found.has(el) && hasOverlayScrollbar(el)) found.add(el)
        }
      }
    }
  }
  const before = [...found].map((el) => [el, el.style.scrollbarWidth] as const)
  for (const el of found) el.style.scrollbarWidth = 'none'
  return () => {
    for (const [el, value] of before) el.style.scrollbarWidth = value
  }
}
