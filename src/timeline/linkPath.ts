import type { EventSide } from '@/api/timeline'

export interface LinkAnchor {
  x: number
  y: number
  side: EventSide
}

/** A cubic curve that leaves each side outward, so the arrow enters its target the way a bar's edge faces it. */
export function linkPath(from: LinkAnchor, to: LinkAnchor): string {
  const reach = Math.max(24, Math.abs(to.x - from.x) / 2)
  const out = (side: EventSide) => (side === 'end' ? reach : -reach)
  const c1 = from.x + out(from.side)
  const c2 = to.x + out(to.side)
  return `M ${from.x} ${from.y} C ${c1} ${from.y}, ${c2} ${to.y}, ${to.x} ${to.y}`
}
