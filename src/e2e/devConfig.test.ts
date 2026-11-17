import { describe, expect, it } from 'vitest'
import { devConfigPatch } from './devConfig'

const config = {
  build: { devUrl: 'http://localhost:1420', frontendDist: '../dist' },
  app: { security: { csp: "default-src 'self'", devCsp: "default-src 'self'; connect-src 'self' ws://localhost:1420 http://localhost:1420 ipc:" } },
}

describe('devConfigPatch', () => {
  it('moves the dev URL to the new port', () => {
    expect(devConfigPatch(config, 1421).build?.devUrl).toBe('http://localhost:1421')
  })

  it('moves every dev-server address in the development CSP', () => {
    const devCsp = devConfigPatch(config, 1421).app?.security?.devCsp
    expect(devCsp).toContain('ws://localhost:1421')
    expect(devCsp).toContain('http://localhost:1421')
    expect(devCsp).not.toContain('1420')
  })

  it('keeps the rest of the development CSP', () => {
    expect(devConfigPatch(config, 1421).app?.security?.devCsp).toContain("default-src 'self'; connect-src 'self'")
  })

  it('carries only what changed, so merging it leaves the other settings alone', () => {
    expect(Object.keys(devConfigPatch(config, 1421))).toEqual(['build', 'app'])
    expect(devConfigPatch(config, 1421).build).toEqual({ devUrl: 'http://localhost:1421' })
  })

  it('copes with a config that has no development CSP', () => {
    expect(devConfigPatch({ build: { devUrl: 'http://localhost:1420' } }, 1422)).toEqual({ build: { devUrl: 'http://localhost:1422' } })
  })

  it('lowers the window minimum for the test run only when asked, keeping the rest of the window', () => {
    const withWindow = { ...config, app: { ...config.app, windows: [{ title: 'Novelink', width: 1280, minWidth: 960, minHeight: 600 }] } }
    const lowered = devConfigPatch(withWindow, 1421, 480)
    expect(lowered.app?.windows).toEqual([{ title: 'Novelink', width: 1280, minWidth: 480, minHeight: 600 }])
    expect(devConfigPatch(withWindow, 1421).app?.windows).toBeUndefined()
  })
})
