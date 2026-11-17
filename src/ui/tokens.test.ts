import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrastRatio } from '@/db/entityVisual'

const root = process.cwd()
const tokensCss = readFileSync(resolve(root, 'src/ui/tokens.css'), 'utf8')
const HARD_CODED_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/
const BUNDLED_FAMILIES = ['Noto Sans TC', 'Noto Serif TC', 'Departure Mono']

function block(selector: string): string {
  const start = tokensCss.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`missing token block: ${selector}`)
  return tokensCss.slice(start, tokensCss.indexOf('}', start))
}

function colors(source: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of source.matchAll(/--(cat-[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out.set(m[1], m[2])
  return out
}

const light = colors(block(':root, [data-theme="light"]'))
const dark = colors(block('[data-theme="dark"]'))
const REQUIRED = [
  'cat-bg', 'cat-panel', 'cat-ink', 'cat-sub', 'cat-line', 'cat-line-soft', 'cat-bar', 'cat-bar-ink', 'cat-sel', 'cat-sel-ink',
  'cat-primary', 'cat-primary-ink', 'cat-primary-hover', 'cat-focus', 'cat-danger', 'cat-lane-1', 'cat-lane-2', 'cat-lane-3',
]

function uiFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return uiFiles(path)
    return /\.(vue|css)$/.test(name) && name !== 'tokens.css' ? [path] : []
  })
}

describe('catalogue tokens', () => {
  it('defines every required colour in both themes', () => {
    for (const name of REQUIRED) {
      expect(light.has(name), `light ${name}`).toBe(true)
      expect(dark.has(name), `dark ${name}`).toBe(true)
    }
  })

  it('defines the same colour names in both themes, so a theme switch changes only values', () => {
    expect([...light.keys()].sort()).toEqual([...dark.keys()].sort())
  })

  it('keeps every custom property under the cat- prefix', () => {
    const names = [...tokensCss.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1])
    expect(names.length).toBeGreaterThan(0)
    expect(names.filter((n) => !n.startsWith('cat-'))).toEqual([])
  })

  it('names only the bundled font families', () => {
    const values = [...tokensCss.matchAll(/--cat-font-[\w-]+:\s*([^;]+);/g)].map((m) => m[1])
    expect(values.length).toBeGreaterThan(0)
    for (const value of values) {
      for (const family of value.matchAll(/"([^"]+)"/g)) expect(BUNDLED_FAMILIES).toContain(family[1])
    }
  })

  it.each([
    ['light', light],
    ['dark', dark],
  ])('keeps text readable in the %s theme', (_name, theme) => {
    const at = (key: string) => theme.get(key)!
    expect(contrastRatio(at('cat-ink'), at('cat-bg'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(at('cat-sub'), at('cat-bg'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(at('cat-sub'), at('cat-panel'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(at('cat-primary-ink'), at('cat-primary'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(at('cat-primary-ink'), at('cat-primary-hover'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(at('cat-sel-ink'), at('cat-sel'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(at('cat-bar-ink'), at('cat-bar'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(at('cat-focus'), at('cat-bg'))).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(at('cat-danger'), at('cat-panel'))).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(at('cat-line'), at('cat-panel'))).toBeGreaterThanOrEqual(1.3)
  })
})

describe('lane colours', () => {
  const LANES = ['cat-lane-1', 'cat-lane-2', 'cat-lane-3']

  it('are the same in both themes, since a lane is the same lane in either', () => {
    for (const name of LANES) expect(light.get(name), name).toBe(dark.get(name))
  })

  it.each([
    ['light', light],
    ['dark', dark],
  ])('stand out against the ground and the panel in the %s theme', (theme, colors) => {
    for (const name of LANES) {
      for (const ground of ['cat-bg', 'cat-panel']) {
        expect(contrastRatio(colors.get(name)!, colors.get(ground)!), `${theme} ${name} on ${ground}`).toBeGreaterThanOrEqual(3)
      }
    }
  })
})

describe('catalogue components', () => {
  it('use no hard-coded colour; colour comes from the tokens', () => {
    const hits = uiFiles(resolve(root, 'src/ui')).filter((path) => HARD_CODED_COLOR.test(readFileSync(path, 'utf8')))
    expect(hits).toEqual([])
  })

  it.each([
    ['light', light],
    ['dark', dark],
  ])('shows the chosen state as a soft tint of the warm accent, not as a black and white inversion, in the %s theme', (_name, theme) => {
    const at = (key: string) => theme.get(key)!
    // Soft: the chosen fill sits close to the ground and the panel it lies on, and is not the ink.
    expect(at('cat-sel')).not.toBe(at('cat-ink'))
    for (const ground of ['cat-bg', 'cat-panel']) {
      const ratio = contrastRatio(at('cat-sel'), at(ground))
      expect(ratio, ground).toBeLessThan(2)
      expect(ratio, ground).toBeGreaterThan(1.05)
    }
    // Warm: its text is the accent family (red leads green and blue), as in the old chapter list.
    const [red, green, blue] = [1, 3, 5].map((i) => parseInt(at('cat-sel-ink').slice(i, i + 2), 16))
    expect(red).toBeGreaterThan(green + 30)
    expect(red).toBeGreaterThan(blue + 30)
  })
})
