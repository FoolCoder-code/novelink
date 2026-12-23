import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(resolve(process.cwd(), 'src', path), 'utf8')

describe('whole-UI scale', () => {
  it('leaves the zoom to the window, so pointer positions and boxes share one unit', () => {
    expect(read('styles/base.css')).not.toMatch(/zoom:/)
  })

  it('lets the shell get as small as the window is at a large scale', () => {
    const shell = read('components/shell/AppShell.vue').match(/\.nl\.nl-shell \{([^}]*)\}/)?.[1] ?? ''
    expect(shell).toContain('height: 100%')
    expect(shell).not.toMatch(/min-(width|height)/)
  })
})
