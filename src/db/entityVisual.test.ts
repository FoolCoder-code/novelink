import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BUILTIN_VISUALS,
  colorVar,
  contrastRatio,
  ENTITY_COLOR_TOKENS,
  isEntityColor,
  isEntityColorToken,
  isHexColor,
  isShape,
  normalizeHexColor,
  needsContrastOutline,
  SHAPES,
} from './entityVisual'

const tokensCss = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')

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
const darkOverrides = parseHexTokens(themeBlock('[data-theme="dark"]'))
const themes = {
  light: lightTokens,
  dark: new Map([...lightTokens, ...darkOverrides]),
}

const SURFACES = ['surface-0', 'surface-1', 'surface-2'] as const

describe('entity color contrast', () => {
  for (const [theme, tokens] of Object.entries(themes)) {
    for (const token of ENTITY_COLOR_TOKENS) {
      for (const surface of SURFACES) {
        it(`${theme}: --${token} on --${surface} is at least 3:1`, () => {
          const fg = tokens.get(token)
          const bg = tokens.get(surface)
          expect(fg, `--${token} missing in ${theme}`).toBeDefined()
          expect(bg, `--${surface} missing in ${theme}`).toBeDefined()
          expect(contrastRatio(fg!, bg!)).toBeGreaterThanOrEqual(3)
        })
      }
    }
  }
})

describe('isShape', () => {
  it.each(SHAPES)('accepts %s', (shape) => {
    expect(isShape(shape)).toBe(true)
  })

  it.each(['square', 'Circle', '', 'hexagon ', undefined, null, 1])('rejects %s', (value) => {
    expect(isShape(value)).toBe(false)
  })
})

describe('isEntityColorToken', () => {
  it.each(ENTITY_COLOR_TOKENS)('accepts %s', (token) => {
    expect(isEntityColorToken(token)).toBe(true)
  })

  it.each(['ink', 'entity-unknown', 'accent', '', undefined, 0])('rejects %s', (value) => {
    expect(isEntityColorToken(value)).toBe(false)
  })
})

describe('isHexColor', () => {
  it.each(['#000000', '#a1b2c3', '#ffffff', '#FFFFFF', '#A1b2C3'])('accepts %s', (value) => {
    expect(isHexColor(value)).toBe(true)
  })

  it.each(['#GGGGGG', '#fff', '#ffffffff', 'ffffff', '#12345g', ' #ffffff', '', undefined, 1])(
    'rejects %j',
    (value) => {
      expect(isHexColor(value)).toBe(false)
    },
  )
})

describe('normalizeHexColor', () => {
  it('lowercases any-case hex', () => {
    expect(normalizeHexColor('#3A6EA5')).toBe('#3a6ea5')
    expect(normalizeHexColor('#a1b2c3')).toBe('#a1b2c3')
  })
})

describe('isEntityColor', () => {
  it('accepts palette tokens and hex values', () => {
    expect(isEntityColor('entity-item')).toBe(true)
    expect(isEntityColor('#3a6ea5')).toBe(true)
    expect(isEntityColor('#3A6EA5')).toBe(true)
    expect(isEntityColor('red')).toBe(false)
  })
})

describe('colorVar', () => {
  it('maps a known token to its CSS variable', () => {
    expect(colorVar('entity-location')).toBe('var(--entity-location)')
  })

  it('passes a validated hex value through as the fill, lowercased', () => {
    expect(colorVar('#3a6ea5')).toBe('#3a6ea5')
    expect(colorVar('#3A6EA5')).toBe('#3a6ea5')
  })

  it('falls back for a malformed hex value', () => {
    expect(colorVar('#3a6ea5; background: red')).toBe('var(--ink-muted)')
  })

  it.each([
    'ink',
    'red); background: url(evil',
    'entity-unknown',
    '',
  ])('falls back to --ink-muted for %j', (value) => {
    expect(colorVar(value)).toBe('var(--ink-muted)')
  })
})

describe('BUILTIN_VISUALS', () => {
  it('covers the five built-in types by Chinese name', () => {
    expect(Object.keys(BUILTIN_VISUALS)).toEqual(['角色', '地點', '物品', '勢力', '事件'])
  })

  it('maps each built-in type to its shape and color', () => {
    expect(BUILTIN_VISUALS['角色']).toEqual({ shape: 'circle', color: 'entity-character' })
    expect(BUILTIN_VISUALS['地點']).toEqual({ shape: 'diamond', color: 'entity-location' })
    expect(BUILTIN_VISUALS['物品']).toEqual({ shape: 'triangle', color: 'entity-item' })
    expect(BUILTIN_VISUALS['勢力']).toEqual({ shape: 'hexagon', color: 'entity-faction' })
    expect(BUILTIN_VISUALS['事件']).toEqual({ shape: 'rounded-square', color: 'entity-event' })
  })

  it('uses only valid shapes and color tokens', () => {
    for (const visual of Object.values(BUILTIN_VISUALS)) {
      expect(isShape(visual.shape)).toBe(true)
      expect(isEntityColorToken(visual.color)).toBe(true)
    }
  })
})

describe('contrastRatio', () => {
  it('is 21 for black on white', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
  })

  it('is symmetric', () => {
    expect(contrastRatio('#3a6ea5', '#f5f5f3')).toBeCloseTo(contrastRatio('#f5f5f3', '#3a6ea5'), 10)
  })
})

describe('needsContrastOutline', () => {
  const lightSurfaces = ['#f5f5f3', '#fcfcfb', '#ffffff', '#ffffff']
  const darkSurfaces = ['#151515', '#1b1b19', '#20201e', '#292826']

  it('is false when the custom fill reaches 3:1 on every surface', () => {
    expect(needsContrastOutline('#3a6ea5', lightSurfaces)).toBe(false)
  })

  it('is true when a pale custom fill fails 3:1 on a light surface', () => {
    expect(needsContrastOutline('#d8f5e0', lightSurfaces)).toBe(true)
  })

  it('is true when a fill passes on light but fails on one dark surface', () => {
    expect(needsContrastOutline('#3a6ea5', lightSurfaces)).toBe(false)
    expect(needsContrastOutline('#3a6ea5', darkSurfaces)).toBe(true)
  })

  it('ignores surfaces that are not hex values', () => {
    expect(needsContrastOutline('#3a6ea5', [''])).toBe(false)
  })

  it('is false for a palette token, which is not a custom fill', () => {
    expect(needsContrastOutline('entity-item', darkSurfaces)).toBe(false)
  })
})
