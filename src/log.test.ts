import { beforeEach, expect, it, vi } from 'vitest'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke }))

import { logError, logInfo, logWarn } from './log'

beforeEach(() => {
  invoke.mockReset()
  vi.restoreAllMocks()
})

it('forwards each level to the log plugin with its numeric code', () => {
  invoke.mockResolvedValue(undefined)
  logInfo('a')
  logWarn('b')
  logError('c')
  expect(invoke).toHaveBeenNthCalledWith(1, 'plugin:log|log', { level: 3, message: 'a' })
  expect(invoke).toHaveBeenNthCalledWith(2, 'plugin:log|log', { level: 4, message: 'b' })
  expect(invoke).toHaveBeenNthCalledWith(3, 'plugin:log|log', { level: 5, message: 'c' })
})

it('falls back to the console when the backend rejects', async () => {
  invoke.mockRejectedValue(new Error('no ipc'))
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect(() => logWarn('offline')).not.toThrow()
  await Promise.resolve()
  await Promise.resolve()
  expect(warn).toHaveBeenCalledWith('offline')
})

it('never throws when invoke throws synchronously', () => {
  invoke.mockImplementation(() => {
    throw new Error('no window')
  })
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(() => logError('boom')).not.toThrow()
  expect(error).toHaveBeenCalledWith('boom')
})
