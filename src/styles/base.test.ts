import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const base = readFileSync(resolve(process.cwd(), 'src/styles/base.css'), 'utf8')

function ruleBody(selector: string): string {
  const start = base.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`missing rule ${selector}`)
  return base.slice(start, base.indexOf('}', start))
}

describe('color-scheme per theme', () => {
  it('declares light for the default root and the light theme', () => {
    expect(ruleBody(':root, [data-theme="light"]')).toMatch(/color-scheme\s*:\s*light/)
  })

  it('declares dark for the dark theme so native popups follow it', () => {
    expect(ruleBody('[data-theme="dark"]')).toMatch(/color-scheme\s*:\s*dark/)
  })
})
