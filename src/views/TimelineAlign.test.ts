import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(join(process.cwd(), 'src/components/timeline/TimelineBlock.vue'), 'utf8')
const styles = source.slice(source.indexOf('<style scoped>'), source.indexOf('</style>'))

/** The declarations of the first rule whose selector is exactly `selector`. */
function declarations(selector: string): string {
  const match = styles.match(new RegExp(`(?:^|\\n|\\})\\s*${selector.replace(/[.>\s]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`))
  return match?.[1] ?? ''
}

describe('timeline event block alignment', () => {
  it('centres the icon and the title on one line', () => {
    expect(declarations('.tlv__ev')).toMatch(/display:\s*flex/)
    expect(declarations('.tlv__ev')).toMatch(/align-items:\s*center/)
  })
})

describe('timeline axis controls', () => {
  it('lays the header on the rows\' columns: the calendar name over the lane names, the arrows over the track', () => {
    const head = declarations('.tlv__axis-head')
    expect(head).toMatch(/grid-row:\s*1/)
    expect(head).toMatch(/grid-column:\s*1 \/ -1/)
    expect(head).toMatch(/display:\s*grid/)
    expect(head).toMatch(/grid-template-columns:\s*160px minmax\(0, 1fr\)/)
    expect(declarations('.tlv__row')).toMatch(/grid-template-columns:\s*160px minmax\(0, 1fr\)/)
    expect(declarations('.tlv__head-nav')).toMatch(/justify-content:\s*space-between/)
  })

  it('starts the calendar name, the lane marks and the folded note at one left edge', () => {
    for (const selector of ['.tlv__head-name', '.tlv__name']) expect(declarations(selector)).toMatch(/padding[^;]*32px/)
  })

  it('puts the tick line on the second axis line, in the track column', () => {
    const ticks = declarations('.tlv__row--axis > .tlv__viewport')
    expect(ticks).toMatch(/grid-row:\s*2/)
    expect(ticks).toMatch(/grid-column:\s*2/)
  })

  it('pads the header line with tokens only', () => {
    const spacing = [...declarations('.tlv__axis-head').matchAll(/(?:padding|margin|gap)[-a-z]*:\s*([^;]+);/g)].map((m) => m[1]!)
    expect(spacing.length).toBeGreaterThan(0)
    for (const value of spacing) expect(value).not.toMatch(/\d+px/)
  })

  it('keeps the axis and the lane names in view while a tall calendar scrolls', () => {
    expect(declarations('.tlv__row--axis')).toMatch(/position:\s*sticky/)
    expect(declarations('.tlv__name')).toMatch(/position:\s*sticky/)
    expect(declarations('.tlv__name')).toMatch(/top:\s*calc\(var\(--tlv-axis-h/)
  })
})
