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

export function layoutFaults(_facts: PageFacts): Fault[] {
  return []
}

export function describeFaults(_faults: readonly Fault[], _max?: number): string {
  return ''
}
