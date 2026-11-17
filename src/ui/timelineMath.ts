/** The visible window of an axis. A position is any number: days, years or ticks, whatever the page counts in. */
export interface AxisView {
  start: number
  pxPerUnit: number
}

export interface TierItem {
  at: number
  width: number
}

export interface Peak {
  at: number
  height: number
}

/** Where a position falls on the axis, in px from the left edge of the view. */
export function pxAt(at: number, view: AxisView): number {
  return (at - view.start) * view.pxPerUnit
}

/** The position at a px offset from the left edge of the view. */
export function unitAt(px: number, view: AxisView): number {
  return px / view.pxPerUnit + view.start
}

// shortcut: an estimate from the character kind, not a measurement; replace it with a real text measure if names ever overflow their tier.
const WIDE = /[⺀-鿿＀-￯]/

/** About how wide a name is: a full em for each CJK character, 0.6 em for the rest. */
export function estimateNameWidth(name: string, fontPx = 13): number {
  let width = 0
  for (const char of name) width += WIDE.test(char) ? fontPx : fontPx * 0.6
  return width
}

/**
 * The tier of each item, in the input order, so names that would collide sit on different rows.
 * An item takes the lowest tier whose last name has ended by at least `gap` px before it begins.
 */
export function assignTiers(items: readonly TierItem[], view: AxisView, gap = 8): number[] {
  const order = items.map((_, index) => index).sort((a, b) => items[a].at - items[b].at)
  const ends: number[] = []
  const tiers = new Array<number>(items.length).fill(0)
  for (const index of order) {
    const left = pxAt(items[index].at, view)
    let tier = ends.findIndex((end) => end + gap <= left)
    if (tier === -1) {
      tier = ends.length
      ends.push(0)
    }
    ends[tier] = left + items[index].width
    tiers[index] = tier
  }
  return tiers
}

/** The three points of one pulse peak: symmetric around the marker's position, so its centre is that position. */
export function pulsePoints(peak: Peak, view: AxisView, base: number, spread = 9): [number, number][] {
  const x = pxAt(peak.at, view)
  return [
    [x - spread, base],
    [x, base - peak.height],
    [x + spread, base],
  ]
}
