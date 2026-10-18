import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const config = JSON.parse(readFileSync(resolve(process.cwd(), 'src-tauri/tauri.conf.json'), 'utf8'))
const { csp, devCsp } = config.app.security as { csp: unknown; devCsp: unknown }

// Parses "name src src; name src" into a map from directive name to its sources.
function parse(policy: string): Map<string, string[]> {
  return new Map(
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter((tokens) => tokens[0])
      .map(([name, ...sources]) => [name, sources]),
  )
}

const remoteSchemes = /^(https?|wss?):/

describe.each([
  ['csp', csp, ['http://ipc.localhost']],
  ['devCsp', devCsp, ['http://ipc.localhost', 'http://localhost:1420', 'ws://localhost:1420']],
])('%s', (_name, policy, allowedRemote) => {
  it('is a non-empty string, not disabled', () => {
    expect(typeof policy).toBe('string')
    expect((policy as string).trim()).not.toBe('')
  })

  it('never allows eval or wildcard sources', () => {
    const tokens = [...parse(policy as string).values()].flat()
    expect(tokens).not.toContain("'unsafe-eval'")
    expect(tokens.some((token) => token.includes('*'))).toBe(false)
  })

  it('only allows remote origins that the app needs', () => {
    const tokens = [...parse(policy as string).values()].flat()
    const remote = tokens.filter((token) => remoteSchemes.test(token))
    expect(remote.every((token) => (allowedRemote as string[]).includes(token))).toBe(true)
  })

  it('defaults to same-origin and allows scripts only from the app itself', () => {
    const directives = parse(policy as string)
    expect(directives.get('default-src')).toEqual(["'self'"])
    expect(directives.get('script-src')).toEqual(["'self'"])
  })
})
