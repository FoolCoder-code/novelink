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
  it('keeps the right button group a --space-3 gap from the container edge', () => {
    expect(declarations('.tlv__nav--end')).toMatch(/padding-right:\s*var\(--space-3\)/)
    expect(declarations('.tlv__nav--end')).toMatch(/margin-left:\s*auto/)
  })

  it('puts the calendar name and both arrow groups on one header line', () => {
    const head = declarations('.tlv__axis-head')
    expect(head).toMatch(/grid-row:\s*1/)
    expect(head).toMatch(/grid-column:\s*1 \/ -1/)
    expect(head).toMatch(/display:\s*flex/)
    expect(head).toMatch(/align-items:\s*center/)
  })

  it('puts the tick line on the second axis line, in the track column', () => {
    const ticks = declarations('.tlv__row--axis > .tlv__viewport')
    expect(ticks).toMatch(/grid-row:\s*2/)
    expect(ticks).toMatch(/grid-column:\s*2/)
  })

  it('leaves a space-2 gap between the arrow line and the tick line', () => {
    expect(declarations('.tlv__axis-head')).toMatch(/padding-bottom:\s*var\(--space-2\)/)
  })

  it('spaces the axis arrow groups with tokens only', () => {
    for (const selector of ['.tlv__axis-head', '.tlv__nav--end']) {
      const spacing = [...declarations(selector).matchAll(/(?:padding|margin|gap)[-a-z]*:\s*([^;]+);/g)].map((m) => m[1]!)
      expect(spacing.length).toBeGreaterThan(0)
      for (const value of spacing) expect(value).not.toMatch(/\d+px/)
    }
  })
})
