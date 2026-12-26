import { TAG_GAP_PX } from '@/timeline/layout'

/** How far a link dot's centre slides out past its core's side. Far enough to tell it from the 8px resize handle. */
export const DOT_OUT_PX = 14
/** A link dot's drawn radius. */
export const DOT_R_PX = 4
/** The room a resting link needs between a core's end and the name beside it, to turn without touching the name. */
export const TURN_PX = 14

/**
 * How far past the core's end its outside name sits: the usual gap, or the room a link at that end turns in, plus how
 * far the end's dot has slid out (`slide` from 0 to 1), so the name never covers the dot or the line.
 */
export function nameOffset(linkedEnd: boolean, slide = 0, base = TAG_GAP_PX): number {
  return (linkedEnd ? TURN_PX : base) + slide * (DOT_OUT_PX + DOT_R_PX)
}
