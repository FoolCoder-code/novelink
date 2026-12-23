import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(process.cwd(), 'src/components/settings/KeybindSettings.vue'), 'utf8')
const style = source.slice(source.indexOf('<style scoped>'))

function ruleBody(selector: string): string {
  const match = style.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`missing rule ${selector}`)
  return match[1]!
}

describe('KeybindSettings spacing', () => {
  it('wraps the groups in a column that puts a space token between cards', () => {
    expect(source).toMatch(/<div class="nl-keybind">/)
    expect(ruleBody('.nl-keybind')).toMatch(/gap:\s*var\(--space-4\)/)
  })

  it('separates the title from its rows with a space token', () => {
    expect(ruleBody('.nl-keybind__list')).toMatch(/padding:\s*var\(--space-2\)\s+0\s+0/)
  })

  it('keeps the row gap on a space token', () => {
    expect(ruleBody('.nl-keybind__list')).toMatch(/gap:\s*var\(--space-2\)/)
  })
})
