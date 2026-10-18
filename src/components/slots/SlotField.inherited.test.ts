import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('SlotField project tag', () => {
  const sfc = readFileSync(resolve(process.cwd(), 'src/components/slots/SlotField.vue'), 'utf8')
  const rule = (selector: string) => {
    const start = sfc.indexOf(`\n${selector} {`)
    return start < 0 ? '' : sfc.slice(start, sfc.indexOf('}', start))
  }

  it('separates the 專案 tag from the title with the spacing token', () => {
    expect(rule('.nl-slot__head')).toMatch(/gap:\s*var\(--space-2\)/)
  })

  it('aligns the tag baseline with the title', () => {
    expect(sfc).toMatch(/\.nl-slot__head > \.nl-tag \{ align-self: baseline; \}/)
  })
})
