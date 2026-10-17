import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '@/db/entityVisual'

const css = readFileSync(resolve(process.cwd(), 'src/components/mentionStyle.css'), 'utf8')
const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')

function readRule(selector: string): string {
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}

function themeBlock(theme: 'light' | 'dark'): string {
  const selector = theme === 'light' ? ':root, [data-theme="light"] {' : '[data-theme="dark"] {'
  const start = tokens.indexOf(selector)
  return tokens.slice(start, tokens.indexOf('}', start))
}

function tokenHex(theme: 'light' | 'dark', name: string): string {
  const match = themeBlock(theme).match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))
  if (!match) throw new Error(`missing token --${name} in ${theme}`)
  return match[1]!
}

describe('mention style rules', () => {
  it('underline keeps the text colour and adds only a dotted line', () => {
    const rule = readRule("[data-mention-style='underline']")
    expect(rule).toMatch(/--mention-bg:\s*transparent/)
    expect(rule).toMatch(/--mention-fg:\s*currentColor/)
    expect(rule).toMatch(/--mention-deco:\s*underline dotted currentColor/)
  })

  it('tint uses the accent tint background, accent text and a dotted line', () => {
    const rule = readRule("[data-mention-style='tint']")
    expect(rule).toMatch(/--mention-bg:\s*var\(--accent-tint\)/)
    expect(rule).toMatch(/--mention-fg:\s*var\(--accent-text\)/)
    expect(rule).toMatch(/--mention-deco:\s*underline dotted var\(--accent-text\)/)
  })

  it('accent uses accent text with no background and no underline', () => {
    const rule = readRule("[data-mention-style='accent']")
    expect(rule).toMatch(/--mention-bg:\s*transparent/)
    expect(rule).toMatch(/--mention-fg:\s*var\(--accent-text\)/)
    expect(rule).toMatch(/--mention-deco:\s*none/)
  })

  it('every style is read through the same token rule', () => {
    const token = readRule('.mt-token')
    expect(token).toMatch(/background:\s*var\(--mention-bg/)
    expect(token).toMatch(/color:\s*var\(--mention-fg/)
    expect(token).toMatch(/text-decoration:\s*var\(--mention-deco/)
  })

  it('unresolved mentions keep the dashed danger underline in every style', () => {
    const missing = readRule('.mt-token.is-missing')
    expect(missing).toMatch(/color:\s*var\(--danger\)/)
    expect(missing).toMatch(/text-decoration:\s*underline dashed var\(--danger\)/)
    expect(missing).toMatch(/background:\s*transparent/)
  })

  it('uses tokens only and no hard-coded colours', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).not.toMatch(/\b(rgb|hsl)a?\(/)
  })
})

describe.each(['light', 'dark'] as const)('contrast in %s theme', (theme) => {
  const ink = tokenHex(theme, 'ink')
  const accentText = tokenHex(theme, 'accent-text')
  const accentTint = tokenHex(theme, 'accent-tint')
  const danger = tokenHex(theme, 'danger')
  const surfaces = [tokenHex(theme, 'surface-0'), tokenHex(theme, 'surface-3')]

  it('underline text keeps the ink contrast on every field surface', () => {
    for (const surface of surfaces) expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5)
  })

  it('tint text reaches 4.5:1 on its accent tint background', () => {
    expect(contrastRatio(accentText, accentTint)).toBeGreaterThanOrEqual(4.5)
  })

  it('accent text reaches 4.5:1 on every field surface', () => {
    for (const surface of surfaces) expect(contrastRatio(accentText, surface)).toBeGreaterThanOrEqual(4.5)
  })

  it('unresolved text reaches 4.5:1 on every field surface', () => {
    for (const surface of surfaces) expect(contrastRatio(danger, surface)).toBeGreaterThanOrEqual(4.5)
  })
})
