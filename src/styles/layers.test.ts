import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
const layer = (name: string) => Number(tokens.match(new RegExp(`--layer-${name}:\\s*(\\d+)`))?.[1])

describe('layer order', () => {
  it('stacks each overlay above every layer it can open from', () => {
    const order = ['island', 'focus', 'status', 'dialog', 'palette', 'menu', 'tip'].map(layer)
    expect(order.every(Number.isFinite)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(new Set(order).size).toBe(order.length)
  })

  it('puts what follows the pointer in a drag on the tip layer', () => {
    const rule = (file: string, selector: string) => {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8')
      return source.match(new RegExp(`\\n${selector.replace('.', '\\.')} \\{[^}]*\\}`))?.[0] ?? ''
    }
    expect(rule('src/components/timeline/TimelineBlock.vue', '.tlv__drag-tip')).toContain('z-index: var(--layer-tip)')
    expect(rule('src/components/write/ChapterTree.vue', '.nl-chapters__ghost')).toContain('z-index: var(--layer-tip)')
  })

  it('keeps the caret and popups of focus mode clear of the status bar laid over its foot', () => {
    const focus = readFileSync(resolve(process.cwd(), 'src/components/write/FocusView.vue'), 'utf8')
    const rule = focus.match(/\n\.nl-focus \{[^}]*\}/)?.[0] ?? ''
    const shown = focus.match(/\n\.nl-focus\.nl-focus--status \{[^}]*\}/)?.[0] ?? ''
    const pill = focus.match(/\n\.nl-focus--status \.nl-focus__count \{[^}]*\}/)?.[0] ?? ''
    // Only while the bar shows: no empty band otherwise.
    expect(rule).not.toContain('scroll-padding-bottom')
    expect(shown).toContain('scroll-padding-bottom: var(--statusbar-height)')
    expect(pill).toContain('bottom: calc(var(--statusbar-height) + 20px)')
  })

  it('pins the focus mode bar over the text, opaque, and keeps the caret scrolling clear of it', () => {
    const focus = readFileSync(resolve(process.cwd(), 'src/components/write/FocusView.vue'), 'utf8')
    const root = focus.match(/\n\.nl-focus \{[^}]*\}/)?.[0] ?? ''
    const bar = focus.match(/\n\.nl-focus__bar \{[^}]*\}/)?.[0] ?? ''
    expect(bar).toContain('position: sticky')
    expect(bar).toContain('top: 0')
    expect(bar).toContain('background: var(--surface-1)')
    expect(bar).toContain('height: var(--focus-bar-height)')
    expect(root).toContain('scroll-padding-top: var(--focus-bar-height)')
  })

  it('stacks the pinned bar over the editor field but under its mention picker', () => {
    const z = (file: string, selector: string) => {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8')
      const rule = source.match(new RegExp(`\\n${selector.replace(/\./g, '\\.')}(,\\n[^{]*)? \\{[^}]*\\}`))?.[0] ?? ''
      return Number(rule.match(/z-index:\s*(\d+)/)?.[1])
    }
    const bar = z('src/components/write/FocusView.vue', '.nl-focus__bar')
    expect(bar).toBeGreaterThan(z('src/components/MentionTextarea.vue', '.nl-input.nl-textarea'))
    expect(bar).toBeLessThan(z('src/components/MentionTextarea.vue', '.mt-picker'))
  })
})
