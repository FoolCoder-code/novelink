// Runs inside the page. Collects the position of every text or control element and the box that must contain it,
// the visible boxes of its text, what covers each control, and the size of every shared component (`data-ui`).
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
  const ids = new WeakMap()
  let nextId = 1
  const nidOf = (node) => {
    if (!ids.has(node)) ids.set(node, nextId++)
    return ids.get(node)
  }
  // Content nobody can see: a closed <details> body, or anything under a fully transparent ancestor.
  const inClosedDetails = (node) => {
    for (let d = node.closest('details'); d; d = d.parentElement ? d.parentElement.closest('details') : null) {
      if (d.open) continue
      const summary = [...d.children].find((c) => c.tagName === 'SUMMARY')
      if (!summary || !summary.contains(node)) return true
    }
    return false
  }
  const fadedOut = (node) => {
    for (let a = node; a && a !== root; a = a.parentElement) {
      const cs = getComputedStyle(a)
      if (Number(cs.opacity) === 0 || cs.contentVisibility === 'hidden') return true
    }
    return false
  }
  // Whether an element draws anything: a fill, border, shadow, image or text. An empty transparent box does not.
  const alphaOf = (color) => {
    if (color === 'transparent') return 0
    const m = /rgba?\(([^)]+)\)/.exec(color)
    if (!m) return 1
    const parts = m[1].split(/[,/ ]+/).filter(Boolean)
    return parts.length > 3 ? Number(parts[3]) : 1
  }
  const paints = (node) => {
    if (node.matches('img,svg,canvas,video,picture,iframe')) return true
    const cs = getComputedStyle(node)
    if (alphaOf(cs.backgroundColor) > 0.05 || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none') return true
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none' && alphaOf(cs[`border${side}Color`]) > 0.05) return true
    }
    return [...node.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && alphaOf(cs.color) > 0.05
  }
  const labelOf = (node) => {
    const name = node.getAttribute('aria-label') || node.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)
    return `${node.tagName.toLowerCase()}${node.getAttribute('role') ? `[${node.getAttribute('role')}]` : ''} "${name}"`
  }

  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('[aria-hidden="true"],[inert],svg') || inClosedDetails(el) || fadedOut(el)) continue
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue
    const rect = el.getBoundingClientRect()
    if (rect.width <= 1 || rect.height <= 1) continue
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    if (!ownText && !el.matches(interactive)) continue

    const limit = { left: null, right: null, top: null, bottom: null }
    let xFree = false
    let yFree = false
    // What shows: every ancestor that clips, scroll boxes included, and the window. Different from `limit`, which is what must stay reachable.
    const clip = { left: 0, right: vw, top: 0, bottom: vh }
    for (let a = el.parentElement; a && a !== document.body && a !== root; a = a.parentElement) {
      const cs = getComputedStyle(a)
      const r = a.getBoundingClientRect()
      if (cs.overflowX !== 'visible') {
        clip.left = Math.max(clip.left, r.left)
        clip.right = Math.min(clip.right, r.right)
      }
      if (cs.overflowY !== 'visible') {
        clip.top = Math.max(clip.top, r.top)
        clip.bottom = Math.min(clip.bottom, r.bottom)
      }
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
    // A control that declares `data-wraps` holds text that may break, such as a sample sentence, and is not checked.
    const singleLine = el.matches(controls) && !el.hasAttribute('data-wraps')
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
    const boxRect = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
    // The part of a box that shows: inside the ancestors' clip and, when this element clips itself, inside its own box.
    const visible = (r) => {
      let { left, right, top, bottom } = r
      left = Math.max(left, clip.left)
      right = Math.min(right, clip.right)
      top = Math.max(top, clip.top)
      bottom = Math.min(bottom, clip.bottom)
      if (style.overflowX !== 'visible') {
        left = Math.max(left, rect.left)
        right = Math.min(right, rect.right)
      }
      if (style.overflowY !== 'visible') {
        top = Math.max(top, rect.top)
        bottom = Math.min(bottom, rect.bottom)
      }
      return right - left > 0.5 && bottom - top > 0.5 ? { left: round(left), top: round(top), right: round(right), bottom: round(bottom) } : null
    }
    const texts = []
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !node.textContent.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const r of range.getClientRects()) {
        const shown = r.width > 0 ? visible(r) : null
        if (shown) texts.push(shown)
      }
    }
    const control = el.matches(controls)
    let coveredBy = null
    if (control && style.pointerEvents !== 'none') {
      const shown = visible(boxRect)
      if (shown) {
        const cx = (shown.left + shown.right) / 2
        const cy = (shown.top + shown.bottom) / 2
        const stack = cx >= 0 && cy >= 0 && cx < vw && cy < vh ? document.elementsFromPoint(cx, cy) : []
        // Walk down from the top: the first thing above this control that draws something and is not part of it.
        for (const above of stack) {
          if (above === el || el.contains(above)) break
          if (above.contains(el) || above.closest('[data-layered]') || !paints(above)) continue
          coveredBy = labelOf(above)
          break
        }
      }
    }
    const ancestors = []
    for (let a = el.parentElement; a; a = a.parentElement) ancestors.push(nidOf(a))
    elements.push({
      id: labelOf(el),
      left: round(rect.left), top: round(rect.top), right: round(rect.right), bottom: round(rect.bottom),
      limit, singleLine, lines,
      nid: nidOf(el), ancestors, texts, control, layered: el.closest('[data-layered]') !== null, coveredBy,
    })
  }
  // Shared components, compared by kind and size. The part of data-ui before the colon is the kind.
  const components = []
  for (const el of document.body.querySelectorAll('[data-ui]')) {
    if (el.closest('[aria-hidden="true"],[inert]')) continue
    const style = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    if (style.display === 'none' || style.visibility === 'hidden' || rect.width <= 1 || rect.height <= 1) continue
    const radius = style.borderTopLeftRadius.endsWith('%')
      ? (parseFloat(style.borderTopLeftRadius) * Math.min(rect.width, rect.height)) / 100
      : parseFloat(style.borderTopLeftRadius) || 0
    components.push({
      id: labelOf(el),
      kind: el.getAttribute('data-ui').split(':')[0],
      size: el.getAttribute('data-ui-size') ?? '',
      flow: el.hasAttribute('data-ui-flow'),
      height: round(rect.height),
      paddingLeft: parseFloat(style.paddingLeft) || 0,
      paddingRight: parseFloat(style.paddingRight) || 0,
      paddingTop: parseFloat(style.paddingTop) || 0,
      paddingBottom: parseFloat(style.paddingBottom) || 0,
      fontSize: parseFloat(style.fontSize) || 0,
      radius: round(radius),
    })
  }
  // Alignment, measured on the real elements: a marker must sit on the tick with its date, a pulse peak under the marker with its date.
  // Nothing here trusts a position a component reports about itself.
  const centerX = (node) => {
    const r = node.getBoundingClientRect()
    return round(r.left + r.width / 2)
  }
  const alignment = []
  for (const marker of document.querySelectorAll('[data-ui="marker"][data-at]')) {
    const at = marker.getAttribute('data-at')
    const tick = marker.closest('[data-timeline]')?.querySelector(`[data-tick][data-at="${at}"]`)
    alignment.push({ id: labelOf(marker), kind: 'marker', at: Number(at), centerX: centerX(marker), referenceX: tick ? centerX(tick) : null })
  }
  for (const peak of document.querySelectorAll('[data-peak-at]')) {
    const at = peak.getAttribute('data-peak-at')
    const lane = peak.closest('[data-lane]')
    const marker = lane?.querySelector(`[data-ui="marker"][data-at="${at}"]`)
    alignment.push({
      id: `peak ${at} in ${lane?.getAttribute('data-lane')}`,
      kind: 'peak',
      at: Number(at),
      centerX: centerX(peak),
      referenceX: marker ? centerX(marker) : null,
    })
  }
  return { viewport: { width: vw, height: vh }, documentWidth: root.scrollWidth, elements, components, alignment }
}
