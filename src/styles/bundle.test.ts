import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const bundle = readFileSync(resolve(process.cwd(), 'src/styles/bundle.css'), 'utf8')

function ruleBody(selector: string): string {
  const start = bundle.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`missing rule ${selector}`)
  return bundle.slice(start, bundle.indexOf('}', start))
}

describe('.nl-btn sizing', () => {
  it('has no fixed width', () => {
    expect(ruleBody('.nl-btn')).not.toMatch(/(^|[;\s{])width\s*:/)
  })

  it('uses minimum heights so the button grows with its content', () => {
    expect(ruleBody('.nl-btn')).toMatch(/min-height\s*:\s*var\(--control-md\)/)
    expect(ruleBody('.nl-btn')).not.toMatch(/(^|[;\s{])height\s*:/)
    expect(ruleBody('.nl-btn--xs')).toMatch(/min-height\s*:\s*var\(--control-xs\)/)
    expect(ruleBody('.nl-btn--sm')).toMatch(/min-height\s*:\s*var\(--control-sm\)/)
    expect(ruleBody('.nl-btn--lg')).toMatch(/min-height\s*:\s*var\(--control-lg\)/)
  })

  it('keeps the label on one line and never uses text-wrap', () => {
    expect(ruleBody('.nl-btn')).toMatch(/white-space\s*:\s*nowrap/)
    expect(bundle).not.toMatch(/text-wrap\s*:/)
  })
})
