import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(join(process.cwd(), 'src/views/TimelineView.vue'), 'utf8')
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

  it('centres both arrow groups on the tick label line and leaves space below', () => {
    const rule = declarations('.tlv__row--axis > .tlv__nav')
    expect(rule).toMatch(/padding-top:\s*4px/)
    expect(rule).toMatch(/height:\s*28px/)
    expect(rule).toMatch(/padding-bottom:\s*var\(--space-2\)/)
  })
})
