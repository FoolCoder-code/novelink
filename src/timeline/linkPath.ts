import type { EventSide } from '@/api/timeline'

/** Where a link meets an event's core: the x of its start or end, and the core's top and bottom. */
export interface LinkAnchor {
  x: number
  top: number
  bottom: number
  side: EventSide
}

/** How far a link between events on one row dips below them, into the row gap. */
const DIP_PX = 8

/**
 * A curve that leaves each core vertically, from the edge that faces the other event's row, so it reads as joined
 * to the core and never runs under a name tag beside it. Events on one row are joined by a dip below them.
 */
export function linkPath(from: LinkAnchor, to: LinkAnchor): string {
  if (Math.abs(from.top - to.top) < 1) {
    const y = from.bottom + DIP_PX
    return `M ${from.x} ${from.bottom} C ${from.x} ${y}, ${to.x} ${y}, ${to.x} ${to.bottom}`
  }
  const down = to.top > from.top
  const a = down ? from.bottom : from.top
  const b = down ? to.top : to.bottom
  const mid = (a + b) / 2
  return `M ${from.x} ${a} C ${from.x} ${mid}, ${to.x} ${mid}, ${to.x} ${b}`
}
