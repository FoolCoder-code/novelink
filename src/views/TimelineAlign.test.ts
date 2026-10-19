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
    expect(declarations('.tlv__row--axis > .tlv__nav--end')).toMatch(/padding-right:\s*var\(--space-3\)/)
  })

  it('puts both arrow groups on the first axis line, left and right', () => {
    expect(declarations('.tlv__row--axis > .tlv__nav')).toMatch(/grid-row:\s*1/)
    expect(declarations('.tlv__row--axis > .tlv__nav')).toMatch(/grid-column:\s*1/)
    expect(declarations('.tlv__row--axis > .tlv__nav--end')).toMatch(/grid-row:\s*1/)
    expect(declarations('.tlv__row--axis > .tlv__nav--end')).toMatch(/grid-column:\s*2 \/ -1/)
    expect(declarations('.tlv__row--axis > .tlv__nav--end')).toMatch(/justify-self:\s*end/)
  })

  it('puts the tick line on the second axis line, in the track column', () => {
    const ticks = declarations('.tlv__row--axis > .tlv__viewport')
    expect(ticks).toMatch(/grid-row:\s*2/)
    expect(ticks).toMatch(/grid-column:\s*2/)
  })

  it('leaves a space-2 gap between the arrow line and the tick line', () => {
    const rule = declarations('.tlv__row--axis > .tlv__nav')
    expect(rule).not.toMatch(/height:\s*28px/)
    expect(rule).toMatch(/padding-bottom:\s*var\(--space-2\)/)
  })

  it('draws the arrow buttons at their normal size', () => {
    expect(declarations('.tlv__row--axis > .tlv__nav .nl-btn')).toBe('')
  })

  it('spaces the axis arrow groups with tokens only', () => {
    for (const selector of ['.tlv__row--axis > .tlv__nav', '.tlv__row--axis > .tlv__nav--end']) {
      const spacing = [...declarations(selector).matchAll(/(?:padding|margin)[-a-z]*:\s*([^;]+);/g)].map((m) => m[1]!)
      expect(spacing.length).toBeGreaterThan(0)
      for (const value of spacing) expect(value).not.toMatch(/\d+px/)
    }
  })
})
