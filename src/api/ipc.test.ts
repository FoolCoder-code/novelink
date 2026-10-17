import { beforeEach, expect, it, vi } from 'vitest'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke }))

import { call, isIpcError } from './ipc'

beforeEach(() => invoke.mockReset())

it('forwards the command name and arguments', async () => {
  invoke.mockResolvedValue(42)
  await expect(call<number>('x_cmd', { a: 1 })).resolves.toBe(42)
  expect(invoke).toHaveBeenCalledWith('x_cmd', { a: 1 })
})

it('recognises IPC errors', () => {
  expect(isIpcError({ code: 'invalid', message: 'm' })).toBe(true)
  expect(isIpcError({ code: 'confirmRequired', message: 'm' })).toBe(true)
  expect(isIpcError(new Error('x'))).toBe(false)
  expect(isIpcError(null)).toBe(false)
})
