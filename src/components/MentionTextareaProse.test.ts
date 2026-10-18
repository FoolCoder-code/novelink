import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
const source = readFileSync(resolve(process.cwd(), 'src/components/MentionTextarea.vue'), 'utf8')

function themeBlock(selector: string): string {
  const start = tokens.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`missing theme ${selector}`)
  return tokens.slice(start, tokens.indexOf('}', start))
}

function tokenIn(block: string, name: string): string {
  const match = block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))
  if (!match) throw new Error(`missing token --${name}`)
  return match[1]
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** The body of the first rule whose selector line starts with `selector`, inside the component's style block. */
function ruleBody(selector: string): string {
  const style = source.slice(source.indexOf('<style scoped>'))
  const start = style.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`missing rule ${selector}`)
  return style.slice(start, style.indexOf('}', start))
}

const themes = {
  light: themeBlock(':root, [data-theme="light"]'),
  dark: themeBlock('[data-theme="dark"]'),
}
const surfaces = ['surface-0', 'surface-1', 'surface-2', 'surface-3'] as const

describe('prose frame border', () => {
  for (const [theme, block] of Object.entries(themes)) {
    it(`--border-strong reaches 3:1 on every surface in the ${theme} theme`, () => {
      const edge = tokenIn(block, 'border-strong')
      for (const surface of surfaces) {
        expect(contrast(edge, tokenIn(block, surface)), surface).toBeGreaterThanOrEqual(3)
      }
    })
  }

  it('draws the frame from a token, outside the text box', () => {
    expect(ruleBody('.mt-field.is-prose')).toMatch(/box-shadow:\s*0 0 0 1px var\(--border-strong\)/)
    expect(ruleBody('.mt-field.is-prose')).toMatch(/border-radius:\s*var\(--radius-md\)/)
  })

  it('drops the textarea shadow so only the frame draws the edge', () => {
    expect(ruleBody('.mt-field.is-prose .nl-input.nl-textarea')).toMatch(/box-shadow:\s*none/)
  })

  it('keeps the prose metrics and the 2px focus ring unchanged', () => {
    expect(source).toMatch(/padding: var\(--space-4\) var\(--space-5\) 48px;\n  border: 0;/)
    expect(source).toMatch(/font-size: var\(--editor-font-size, 17px\);\n  line-height: var\(--editor-line-height, 30px\);/)
    expect(source).toMatch(/\.nl-input:focus-visible \{ outline: 2px solid var\(--focus-ring\)/)
  })

  it('fades dimmed paragraphs on the base token and turns the fade off for reduced motion', () => {
    expect(ruleBody('.mt-mirror .is-dim')).toMatch(/color:\s*var\(--ink-muted\);\s*transition:\s*color var\(--dur-base\)/)
    expect(source).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.mt-mirror \.is-dim \{ transition: none; \} \}/)
  })

  it('hard-codes no color in the prose rules', () => {
    const prose = [ruleBody('.mt-field.is-prose'), ruleBody('.mt-field.is-prose .nl-input.nl-textarea')]
    for (const rule of prose) expect(rule).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/)
  })
})
