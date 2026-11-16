/** The box an element must stay inside on each side. A null side means a scrolling ancestor makes it reachable. */
export interface Limit {
  left: number | null
  right: number | null
  top: number | null
  bottom: number | null
}

/** One text or control element as measured in the real window. */
export interface ElementFact {
  id: string
  left: number
  top: number
  right: number
  bottom: number
  limit: Limit
  /** True for controls that must stay on one line. */
  singleLine: boolean
  lines: number
}

export interface PageFacts {
  viewport: { width: number; height: number }
  documentWidth: number
  elements: ElementFact[]
}

export interface Fault {
  check: 'outside' | 'wrap' | 'page-scrolls-sideways'
  id: string
  detail: string
}

/** Sub-pixel rounding in layout is not a fault. */
const TOLERANCE = 1

/** True when nothing of the element shows inside its box, for example an axis label panned out of view. */
function fullyOutside(el: ElementFact): boolean {
  const { limit } = el
  return (
    (limit.left !== null && el.right <= limit.left) ||
    (limit.right !== null && el.left >= limit.right) ||
    (limit.top !== null && el.bottom <= limit.top) ||
    (limit.bottom !== null && el.top >= limit.bottom)
  )
}

function crossedEdges(el: ElementFact): string[] {
  const { limit } = el
  if (fullyOutside(el)) return []
  const crossed: string[] = []
  if (limit.left !== null && el.left < limit.left - TOLERANCE) crossed.push(`left by ${Math.round(limit.left - el.left)}px`)
  if (limit.right !== null && el.right > limit.right + TOLERANCE) crossed.push(`right by ${Math.round(el.right - limit.right)}px`)
  if (limit.top !== null && el.top < limit.top - TOLERANCE) crossed.push(`top by ${Math.round(limit.top - el.top)}px`)
  if (limit.bottom !== null && el.bottom > limit.bottom + TOLERANCE) crossed.push(`bottom by ${Math.round(el.bottom - limit.bottom)}px`)
  return crossed
}

/** The layout faults on one page, in page order. Text that is not a single-line control may wrap. */
export function layoutFaults(facts: PageFacts): Fault[] {
  const faults: Fault[] = []
  if (facts.documentWidth > facts.viewport.width + TOLERANCE) {
    faults.push({
      check: 'page-scrolls-sideways',
      id: 'page',
      detail: `page is ${facts.documentWidth}px wide in a ${facts.viewport.width}px window`,
    })
  }
  for (const el of facts.elements) {
    const crossed = crossedEdges(el)
    if (crossed.length > 0) faults.push({ check: 'outside', id: el.id, detail: `outside its box: ${crossed.join(', ')}` })
    if (el.singleLine && el.lines > 1) faults.push({ check: 'wrap', id: el.id, detail: `wraps onto ${el.lines} lines` })
  }
  return faults
}

/** One line per fault for the first `max`, then a count of the rest. */
export function describeFaults(faults: readonly Fault[], max = 5): string {
  if (faults.length === 0) return 'no layout faults'
  const lines = faults.slice(0, max).map((f) => `${f.check}: ${f.id} ${f.detail}`)
  if (faults.length > max) lines.push(`${faults.length - max} more`)
  return lines.join('; ')
}
