import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HANDLERS, UNSUPPORTED } from './handlers'

// Vitest runs from the repo root.
const repoRoot = process.cwd()

function registeredCommands(): string[] {
  const source = readFileSync(join(repoRoot, 'src-tauri/src/lib.rs'), 'utf8')
  return [...source.matchAll(/commands::[a-z_]+::([a-z_]+),/g)].map((match) => match[1]!)
}

function frontendCommands(): string[] {
  const dir = join(repoRoot, 'src/api')
  const files = readdirSync(dir).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  const names = new Set<string>()
  for (const file of files) {
    const source = readFileSync(join(dir, file), 'utf8')
    for (const match of source.matchAll(/call(?:<[^>]*>)?\(\s*'([a-z_]+)'/g)) names.add(match[1]!)
  }
  return [...names]
}

describe('mock command coverage', () => {
  const registered = registeredCommands()

  it('finds the Rust command list', () => {
    expect(registered.length).toBeGreaterThan(100)
  })

  it('answers or explicitly refuses every Rust-registered command', () => {
    const missing = registered.filter((name) => !Object.hasOwn(HANDLERS, name) && !Object.hasOwn(UNSUPPORTED, name))
    expect(missing).toEqual([])
  })

  it('has no handler for a command Rust does not register', () => {
    const stale = Object.keys(HANDLERS).filter((name) => !registered.includes(name))
    expect(stale).toEqual([])
  })

  it('keeps unsupported commands out of the handler table', () => {
    for (const name of Object.keys(UNSUPPORTED)) expect(Object.hasOwn(HANDLERS, name)).toBe(false)
  })

  it('covers every command the frontend api modules call', () => {
    const calls = frontendCommands()
    expect(calls.length).toBeGreaterThan(100)
    expect(calls.filter((name) => !registered.includes(name))).toEqual([])
    expect(calls.filter((name) => !Object.hasOwn(HANDLERS, name) && !Object.hasOwn(UNSUPPORTED, name))).toEqual([])
  })
})
