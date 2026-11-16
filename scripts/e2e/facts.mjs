// Runs inside the page. Collects the position of every text or control element and the box that must contain it.
// shortcut: clipping follows DOM ancestors, not CSS containing blocks, so a fixed or absolute element can be judged
// against the wrong parent; upgrade when a real page needs it.
export function collectFacts() {
  const root = document.documentElement
  const vw = root.clientWidth
  const vh = root.clientHeight
  const hides = (v) => v === 'hidden' || v === 'clip'
  const scrolls = (v) => v === 'auto' || v === 'scroll' || v === 'overlay'
  const rootStyle = getComputedStyle(getComputedStyle(root).overflowY !== 'visible' ? root : document.body)
  const pageScrollsY = !hides(rootStyle.overflowY)
  const controls = 'button,[role=button],[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox]'
  const interactive = `${controls},a,input,select,textarea,img,svg`
  const round = (n) => Math.round(n * 10) / 10
  const elements = []

  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('[aria-hidden="true"],[inert],svg')) continue
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue
    const rect = el.getBoundingClientRect()
    if (rect.width <= 1 || rect.height <= 1) continue
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    if (!ownText && !el.matches(interactive)) continue

    const limit = { left: null, right: null, top: null, bottom: null }
    let xFree = false
    let yFree = false
    for (let a = el.parentElement; a && a !== document.body && a !== root; a = a.parentElement) {
      const cs = getComputedStyle(a)
      const r = a.getBoundingClientRect()
      // A viewport the user moves, such as a timeline axis, is reachable like a scroll box.
      if (a.hasAttribute('data-pannable')) {
        xFree = true
        yFree = true
        continue
      }
      if (!xFree) {
        if (scrolls(cs.overflowX)) xFree = true
        else if (hides(cs.overflowX)) {
          limit.left = Math.max(limit.left ?? -Infinity, r.left)
          limit.right = Math.min(limit.right ?? Infinity, r.right)
        }
      }
      if (!yFree) {
        if (scrolls(cs.overflowY)) yFree = true
        else if (hides(cs.overflowY)) {
          limit.top = Math.max(limit.top ?? -Infinity, r.top)
          limit.bottom = Math.min(limit.bottom ?? Infinity, r.bottom)
        }
      }
    }
    if (!xFree) {
      limit.left = Math.max(limit.left ?? -Infinity, 0)
      limit.right = Math.min(limit.right ?? Infinity, vw)
    }
    if (!yFree && !pageScrollsY) {
      limit.top = Math.max(limit.top ?? -Infinity, 0)
      limit.bottom = Math.min(limit.bottom ?? Infinity, vh)
    }
    for (const key of Object.keys(limit)) if (!Number.isFinite(limit[key])) limit[key] = null

    // A control wraps when one of its text nodes breaks across lines. Stacked children, such as a title above a date, are not a wrap.
    const singleLine = el.matches(controls)
    let lines = 1
    if (singleLine) {
      const gap = 0.5 * (parseFloat(style.fontSize) || 14)
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim()) continue
        const host = node.parentElement.getBoundingClientRect()
        if (host.width <= 1 || host.height <= 1) continue // visually hidden text, for screen readers only
        const range = document.createRange()
        range.selectNodeContents(node)
        const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top).sort((p, q) => p - q)
        const count = tops.reduce((n, top, i) => (i === 0 || top - tops[i - 1] > gap ? n + 1 : n), 0)
        lines = Math.max(lines, count)
      }
    }
    const name = el.getAttribute('aria-label') || el.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)
    elements.push({
      id: `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[${el.getAttribute('role')}]` : ''} "${name}"`,
      left: round(rect.left), top: round(rect.top), right: round(rect.right), bottom: round(rect.bottom),
      limit, singleLine, lines,
    })
  }
  return { viewport: { width: vw, height: vh }, documentWidth: root.scrollWidth, elements }
}
