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

describe('mention switch rules', () => {
  it('underline on adds a dotted line in the text colour, off removes it', () => {
    expect(readRule("[data-mention-underline='on']")).toMatch(
      /--mention-deco:\s*underline dotted currentColor/,
    )
    expect(readRule("[data-mention-underline='off']")).toMatch(/--mention-deco:\s*none/)
  })

  it('tint on uses the accent tint background, off uses none', () => {
    expect(readRule("[data-mention-tint='on']")).toMatch(/--mention-bg:\s*var\(--mention-tint\)/)
    expect(readRule("[data-mention-tint='off']")).toMatch(/--mention-bg:\s*transparent/)
  })

  it('accent on uses accent text, off keeps the text colour', () => {
    expect(readRule("[data-mention-accent='on']")).toMatch(/--mention-fg:\s*var\(--mention-accent\)/)
    expect(readRule("[data-mention-accent='off']")).toMatch(/--mention-fg:\s*currentColor/)
  })

  it('each switch sets only its own variable, so the effects combine freely', () => {
    expect(readRule("[data-mention-underline='on']")).not.toMatch(/--mention-(bg|fg):/)
    expect(readRule("[data-mention-tint='on']")).not.toMatch(/--mention-(fg|deco):/)
    expect(readRule("[data-mention-accent='on']")).not.toMatch(/--mention-(bg|deco):/)
    expect(css).not.toMatch(/data-mention-\w+='(on|off)'\]\s*\[data-mention/)
  })

  it('every mention reads all three variables through the same token rule', () => {
    const token = readRule('.mt-token')
    expect(token).toMatch(/background:\s*var\(--mention-bg/)
    expect(token).toMatch(/color:\s*var\(--mention-fg/)
    expect(token).toMatch(/text-decoration:\s*var\(--mention-deco/)
  })

  it('unresolved mentions keep the dashed danger underline whatever the switches', () => {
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
  const mentionTint = tokenHex(theme, 'mention-tint')
  const mentionAccent = tokenHex(theme, 'mention-accent')
  const danger = tokenHex(theme, 'danger')
  const surfaces = [tokenHex(theme, 'surface-0'), tokenHex(theme, 'surface-3')]

  it('underline text keeps the ink contrast on every field surface', () => {
    for (const surface of surfaces) expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5)
  })

  it('tint alone is visible: at least 1.5:1 against every field surface', () => {
    for (const surface of surfaces) expect(contrastRatio(mentionTint, surface)).toBeGreaterThanOrEqual(1.5)
  })

  it('text on the tint reaches 4.5:1, in ink and in accent', () => {
    expect(contrastRatio(ink, mentionTint)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(mentionAccent, mentionTint)).toBeGreaterThanOrEqual(4.5)
  })

  it('accent text reaches 4.5:1 on every field surface', () => {
    for (const surface of surfaces) expect(contrastRatio(mentionAccent, surface)).toBeGreaterThanOrEqual(4.5)
  })

  it('accent text is clearly distinct from ink: at least 1.5:1 between the two', () => {
    expect(contrastRatio(mentionAccent, ink)).toBeGreaterThanOrEqual(1.5)
  })

  it('unresolved text reaches 4.5:1 on every field surface', () => {
    for (const surface of surfaces) expect(contrastRatio(danger, surface)).toBeGreaterThanOrEqual(4.5)
  })
})
