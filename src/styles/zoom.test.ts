import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(resolve(process.cwd(), 'src', path), 'utf8')

describe('whole-UI zoom', () => {
  it('scales the root by --ui-scale and sizes it to the viewport divided by that scale', () => {
    const rule = read('styles/base.css').match(/^html\s*\{([^}]*)\}/m)?.[1] ?? ''
    expect(rule).toMatch(/zoom:\s*var\(--ui-scale,\s*1\)/)
    expect(rule).toMatch(/width:\s*calc\(100vw\s*\/\s*var\(--ui-scale,\s*1\)\)/)
    expect(rule).toMatch(/height:\s*calc\(100vh\s*\/\s*var\(--ui-scale,\s*1\)\)/)
  })

  it('keeps the shell inside its parent, so no viewport unit is zoomed twice', () => {
    expect(read('components/shell/AppShell.vue')).not.toMatch(/100[vw]h?/)
  })
})
