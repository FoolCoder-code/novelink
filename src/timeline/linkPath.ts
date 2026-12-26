import type { EventSide } from '@/api/timeline'

/**
 * Where a link meets an event: the middle of its core's start (left) or end (right) side, or of the dot slid out
 * there. `top` and `bottom` are the core's. `turn`, when set, is the room before a name beside that side: the line
 * turns within it, toward the other event's row, so it never runs into the name.
 */
export interface LinkAnchor {
  x: number
  y: number
  top: number
  bottom: number
  side: EventSide
  turn?: number
}

/** A link leaves its side straight for at least this long before it bends toward the other end. */
const MIN_REACH_PX = 20
/** How far past a core's top or bottom a turning line runs before it heads for the other end. */
const CLEAR_PX = 4

const out = (a: LinkAnchor) => (a.side === 'start' ? -1 : 1)

interface Exit {
  /** The path from the side to where the free curve begins, or '' when it begins at the side. */
  lead: string
  x: number
  y: number
  /** The direction the free curve leaves in. */
  dx: number
  dy: number
}

/** Where the free part of the line starts at one end, and the short fixed piece before it. */
function exitOf(a: LinkAnchor, other: LinkAnchor): Exit {
  if (!a.turn) return { lead: '', x: a.x, y: a.y, dx: out(a), dy: 0 }
  // Out half the room, a quarter turn of the other half, then straight up or down past the core.
  const up = other.y < a.y - 1
  const r = a.turn / 2
  const x = a.x + out(a) * a.turn
  const y = up ? a.top - CLEAR_PX : a.bottom + CLEAR_PX
  const v = up ? -1 : 1
  return { lead: `H ${a.x + out(a) * r} Q ${x} ${a.y}, ${x} ${a.y + v * r} V ${y}`, x, y, dx: 0, dy: v }
}

/** The fixed piece at the far end, walked backward: from where the free curve ends to the side. */
function tailOf(a: LinkAnchor, exit: Exit): string {
  if (!a.turn) return ''
  const r = a.turn / 2
  return `V ${a.y + exit.dy * r} Q ${exit.x} ${a.y}, ${a.x + out(a) * r} ${a.y} H ${a.x}`
}

/**
 * A curve from one side of a core to a side of another. It leaves each side outward, the start to the left and the
 * end to the right, and bends between them. A target behind the side it leaves loops back through the gap between
 * rows. Beside a name it turns early, within the room left for it.
 */
export function linkPath(from: LinkAnchor, to: LinkAnchor): string {
  const a = exitOf(from, to)
  const b = exitOf(to, from)
  // Two sides on one row that do not face each other across the gap between them: bow below the row, so the line
  // shows instead of running behind the cores.
  const facing = a.dx !== 0 && b.dx === -a.dx && Math.sign(b.x - a.x) === a.dx
  if (Math.abs(a.y - b.y) < 1 && a.dx !== 0 && b.dx !== 0 && !facing) {
    const reach = Math.max(MIN_REACH_PX, Math.abs(b.x - a.x) / 2)
    // A cubic reaches three quarters of the way to its control points.
    const dip = (Math.max(from.bottom - from.y, to.bottom - to.y) + CLEAR_PX) / 0.75
    return `M ${from.x} ${from.y} C ${a.x + a.dx * reach} ${a.y + dip}, ${b.x + b.dx * reach} ${b.y + dip}, ${b.x} ${b.y}`
  }
  // A target behind the side reaches further out, so the loop clears both cores' corners.
  const behind = a.dx !== 0 && Math.sign(b.x - a.x) === -a.dx
  const reach = Math.max(MIN_REACH_PX, Math.abs(b.x - a.x) / 2 + (behind ? MIN_REACH_PX : 0), Math.abs(b.y - a.y) / 2)
  const c1 = `${a.x + a.dx * reach} ${a.y + a.dy * reach}`
  const c2 = `${b.x + b.dx * reach} ${b.y + b.dy * reach}`
  const lead = a.lead ? ` ${a.lead}` : ''
  const tail = tailOf(to, b)
  return `M ${from.x} ${from.y}${lead} C ${c1}, ${c2}, ${b.x} ${b.y}${tail ? ` ${tail}` : ''}`
}
