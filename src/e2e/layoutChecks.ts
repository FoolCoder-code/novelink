/** The box an element must stay inside on each side. A null side means a scrolling ancestor makes it reachable. */
export interface Limit {
  left: number | null
  right: number | null
  top: number | null
  bottom: number | null
}

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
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
  /** Unique number of this element in one measurement, and the numbers of all its ancestors. */
  nid?: number
  ancestors?: number[]
  /** The visible boxes of this element's own text, already clipped to what shows. */
  texts?: Rect[]
  control?: boolean
  /** On or inside a box marked `data-layered`: an intentional overlap. */
  layered?: boolean
  /** A control that something unrelated sits on top of at its centre: the id of that element. */
  coveredBy?: string | null
}

/** A shared component, found by its `data-ui` attribute. */
export interface ComponentFact {
  id: string
  /** The part of `data-ui` before the colon. */
  kind: string
  /** From `data-ui-size`; components of one kind are only compared within one size. */
  size: string
  /** From `data-ui-flow`: the content sets this component's height, so height is not compared. */
  flow?: boolean
  height: number
  paddingLeft: number
  paddingRight: number
  paddingTop: number
  paddingBottom: number
  fontSize: number
  radius: number
}

/** A marker or a pulse peak with the x of the thing it must sit on, as measured in the real window. */
export interface AlignmentFact {
  id: string
  kind: 'marker' | 'peak'
  at: number
  centerX: number
  /** The centre of the real tick (for a marker) or marker (for a peak) with the same `at`; null when there is none. */
  referenceX: number | null
}

export interface PageFacts {
  viewport: { width: number; height: number }
  documentWidth: number
  elements: ElementFact[]
  components?: ComponentFact[]
  alignment?: AlignmentFact[]
}

export interface Fault {
  check: 'outside' | 'wrap' | 'page-scrolls-sideways' | 'same-kind' | 'overlap' | 'misaligned'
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
  faults.push(...overlapFaults(facts.elements), ...sameKindFaults(facts.components ?? []), ...alignmentFaults(facts.alignment ?? []))
  return faults
}

/** What is compared inside one kind and size, with the tolerance for each. */
const SAME_KIND_METRICS: ReadonlyArray<readonly [keyof ComponentFact, number]> = [
  ['height', 1],
  ['paddingLeft', 1],
  ['paddingRight', 1],
  ['paddingTop', 1],
  ['paddingBottom', 1],
  ['fontSize', 0.1],
  ['radius', 0.5],
]

/** The value most components share; the first one seen wins a tie. */
function majority(values: readonly number[], tolerance: number): number {
  let best = values[0]
  let bestCount = 0
  for (const candidate of values) {
    const count = values.filter((v) => Math.abs(v - candidate) <= tolerance).length
    if (count > bestCount) {
      best = candidate
      bestCount = count
    }
  }
  return best
}

/** Components of one kind and size that differ in height, padding, font size or radius. */
export function sameKindFaults(components: readonly ComponentFact[]): Fault[] {
  const groups = new Map<string, ComponentFact[]>()
  for (const c of components) groups.set(`${c.kind}|${c.size}`, [...(groups.get(`${c.kind}|${c.size}`) ?? []), c])
  const found = new Map<ComponentFact, string[]>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    for (const [metric, tolerance] of SAME_KIND_METRICS) {
      const comparable = metric === 'height' ? group.filter((c) => !c.flow) : group
      if (comparable.length < 2) continue
      const reference = majority(comparable.map((c) => c[metric] as number), tolerance)
      for (const c of comparable) {
        const value = c[metric] as number
        if (Math.abs(value - reference) > tolerance) found.set(c, [...(found.get(c) ?? []), `${metric} ${value} (others ${reference})`])
      }
    }
  }
  return components.flatMap((c) => {
    const diffs = found.get(c)
    return diffs ? [{ check: 'same-kind' as const, id: c.id, detail: `differs from other ${c.kind}s in ${diffs.join(', ')}` }] : []
  })
}

function intersectionArea(a: Rect, b: Rect): number {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return width > 0 && height > 0 ? width * height : 0
}

const area = (r: Rect) => (r.right - r.left) * (r.bottom - r.top)

/** Two text boxes collide when they share at least 4px² and a fifth of the smaller box. */
function textsCollide(a: readonly Rect[], b: readonly Rect[]): boolean {
  return a.some((p) => b.some((q) => {
    const shared = intersectionArea(p, q)
    return shared >= 4 && shared >= 0.2 * Math.min(area(p), area(q))
  }))
}

function related(a: ElementFact, b: ElementFact): boolean {
  return (a.nid !== undefined && !!b.ancestors?.includes(a.nid)) || (b.nid !== undefined && !!a.ancestors?.includes(b.nid))
}

/** Overlaps that look wrong: text over text, and a control that something unrelated covers. */
export function overlapFaults(elements: readonly ElementFact[]): Fault[] {
  const faults: Fault[] = []
  const withText = elements.filter((e) => !e.layered && e.texts && e.texts.length > 0)
  for (let i = 0; i < withText.length; i++) {
    for (let j = i + 1; j < withText.length; j++) {
      const a = withText[i]
      const b = withText[j]
      if (related(a, b) || !textsCollide(a.texts!, b.texts!)) continue
      faults.push({ check: 'overlap', id: `${a.id} / ${b.id}`, detail: 'their text collides' })
    }
  }
  for (const e of elements) {
    if (e.control && !e.layered && e.coveredBy) faults.push({ check: 'overlap', id: e.id, detail: `is covered by ${e.coveredBy}` })
  }
  return faults
}

/** Markers off their tick and peaks off their marker by more than a pixel. */
export function alignmentFaults(facts: readonly AlignmentFact[]): Fault[] {
  return facts.flatMap((fact) => {
    if (fact.referenceX === null) return []
    const off = fact.centerX - fact.referenceX
    if (Math.abs(off) <= TOLERANCE) return []
    const target = fact.kind === 'marker' ? 'tick' : 'marker'
    const px = Math.round(Math.abs(off) * 10) / 10
    return [{ check: 'misaligned' as const, id: fact.id, detail: `is ${px}px ${off < 0 ? 'left' : 'right'} of its ${target}` }]
  })
}

/** One line per fault for the first `max`, then a count of the rest. */
export function describeFaults(faults: readonly Fault[], max = 5): string {
  if (faults.length === 0) return 'no layout faults'
  const lines = faults.slice(0, max).map((f) => `${f.check}: ${f.id} ${f.detail}`)
  if (faults.length > max) lines.push(`${faults.length - max} more`)
  return lines.join('; ')
}
