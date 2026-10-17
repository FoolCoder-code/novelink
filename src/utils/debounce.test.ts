import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { debounce } from './debounce'

describe('debounce', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('runs once with the latest arguments after the quiet period', () => {
    const fn = vi.fn()
    const { call } = debounce(fn, 100)
    call(1)
    vi.advanceTimersByTime(60)
    call(2)
    vi.advanceTimersByTime(60)
    expect(fn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(40)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(fn).toHaveBeenCalledWith(2)
  })

  it('flush runs a pending call immediately and clears the timer', () => {
    const fn = vi.fn()
    const { call, flush } = debounce(fn, 100)
    call('x')
    flush()
    expect(fn).toHaveBeenCalledWith('x')
    vi.advanceTimersByTime(200)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('flush with nothing pending does nothing', () => {
    const fn = vi.fn()
    debounce(fn, 10).flush()
    expect(fn).not.toHaveBeenCalled()
  })
})
