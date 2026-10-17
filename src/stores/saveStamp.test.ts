import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lastSavedAt, recordSaved, resetSaveStamp } from './saveStamp'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 9, 17, 9, 5))
  resetSaveStamp()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('saveStamp', () => {
  it('starts with no saved time', () => {
    expect(lastSavedAt.value).toBeNull()
  })

  it('stamps the time when the write resolves and returns its value', async () => {
    const value = await recordSaved(Promise.resolve('ok'))
    expect(value).toBe('ok')
    expect(lastSavedAt.value).toBe(new Date(2026, 9, 17, 9, 5).getTime())
  })

  it('keeps the latest save time', async () => {
    await recordSaved(Promise.resolve(1))
    vi.setSystemTime(new Date(2026, 9, 17, 14, 32))
    await recordSaved(Promise.resolve(2))
    expect(lastSavedAt.value).toBe(new Date(2026, 9, 17, 14, 32).getTime())
  })

  it('leaves the time unchanged when the write rejects', async () => {
    const failed = recordSaved(Promise.reject(new Error('sqlite')))
    await expect(failed).rejects.toThrow('sqlite')
    expect(lastSavedAt.value).toBeNull()
  })
})
