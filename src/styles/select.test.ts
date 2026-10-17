import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '../db/entityVisual'

const bundle = readFileSync(resolve(process.cwd(), 'src/styles/bundle.css'), 'utf8')
const tokensCss = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
const HARD_CODED_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/

function ruleBody(selector: string): string {
  const start = bundle.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`missing rule ${selector}`)
  return bundle.slice(start, bundle.indexOf('}', start))
}

function themeBlock(selector: string): string {
  const start = tokensCss.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`missing theme block: ${selector}`)
  return tokensCss.slice(start, tokensCss.indexOf('}', start))
}

function parseHexTokens(block: string): Map<string, string> {
  const tokens = new Map<string, string>()
  for (const match of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    tokens.set(match[1], match[2])
  }
  return tokens
}

const lightTokens = parseHexTokens(themeBlock(':root, [data-theme="light"]'))
const darkTokens = new Map([...lightTokens, ...parseHexTokens(themeBlock('[data-theme="dark"]'))])
const themes = { light: lightTokens, dark: darkTokens }

describe('native select styling', () => {
  const selectRules = [
    'select.nl-input',
    'select.nl-input:disabled',
    'select.nl-input option',
    'select.nl-input option:checked',
  ]

  it.each(selectRules)('%s uses tokens and no hard-coded colors', (selector) => {
    const body = ruleBody(selector)
    expect(body).not.toMatch(HARD_CODED_COLOR)
    for (const prop of body.matchAll(/(?:^|[;{\s])((?:background-)?color)\s*:\s*([^;}]+)/g)) {
      expect(prop[2]).toMatch(/^var\(--/)
    }
  })

  it('sets the control background and text from the input tokens', () => {
    expect(ruleBody('select.nl-input')).toMatch(/background-color\s*:\s*var\(--surface-3\)/)
  })

  it('removes the native appearance so the token background is painted', () => {
    expect(ruleBody('select.nl-input')).toMatch(/appearance\s*:\s*none/)
  })

  it('keeps the 2px focus ring on the input', () => {
    expect(ruleBody('.nl-input:focus')).toMatch(/outline\s*:\s*2px solid var\(--focus-ring\)/)
  })
})

describe('select contrast per theme', () => {
  const pairs = [
    { name: 'control text on control surface', fg: 'ink', bg: 'surface-3' },
    { name: 'option text on option surface', fg: 'ink', bg: 'surface-2' },
    { name: 'checked option text on tint', fg: 'accent-text', bg: 'accent-tint' },
  ] as const

  for (const [theme, tokens] of Object.entries(themes)) {
    for (const pair of pairs) {
      it(`${theme}: ${pair.name} is at least 4.5:1`, () => {
        const fg = tokens.get(pair.fg)
        const bg = tokens.get(pair.bg)
        expect(fg, `missing --${pair.fg}`).toBeDefined()
        expect(bg, `missing --${pair.bg}`).toBeDefined()
        expect(contrastRatio(fg!, bg!)).toBeGreaterThanOrEqual(4.5)
      })
    }
  }
})
