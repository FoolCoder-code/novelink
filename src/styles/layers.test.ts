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
    expect(rule).toContain('scroll-padding-bottom: var(--statusbar-height)')
  })
})
