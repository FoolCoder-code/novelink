import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useToastStore } from './toast'

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
})

afterEach(() => {
  useToastStore().clear()
  vi.useRealTimers()
})

describe('toast store', () => {
  it('defaults to an error kind', () => {
    const toast = useToastStore()
    toast.push('壞掉了')
    expect(toast.current?.kind).toBe('error')
  })

  it('keeps an error for 10 seconds', () => {
    const toast = useToastStore()
    toast.push('壞掉了', 'error')
    vi.advanceTimersByTime(9_999)
    expect(toast.current?.text).toBe('壞掉了')
    vi.advanceTimersByTime(1)
    expect(toast.current).toBeNull()
  })

  it('keeps info and success for 6 seconds', () => {
    const toast = useToastStore()
    toast.push('已儲存', 'success')
    vi.advanceTimersByTime(5_999)
    expect(toast.current?.kind).toBe('success')
    vi.advanceTimersByTime(1)
    expect(toast.current).toBeNull()

    toast.push('提示', 'info')
    vi.advanceTimersByTime(6_000)
    expect(toast.current).toBeNull()
  })

  it('replaces the current message', () => {
    const toast = useToastStore()
    toast.push('第一則', 'error')
    toast.push('第二則', 'info')
    expect(toast.current?.text).toBe('第二則')
    expect(toast.current?.kind).toBe('info')
  })

  it('restarts the timer when a message is pushed again', () => {
    const toast = useToastStore()
    toast.push('第一則', 'info')
    vi.advanceTimersByTime(5_000)
    toast.push('第二則', 'info')
    vi.advanceTimersByTime(5_000)
    expect(toast.current?.text).toBe('第二則')
    vi.advanceTimersByTime(1_000)
    expect(toast.current).toBeNull()
  })

  it('restarts the timer for identical consecutive texts', () => {
    const toast = useToastStore()
    toast.push('同一則', 'error')
    const firstId = toast.current?.id
    vi.advanceTimersByTime(9_000)
    toast.push('同一則', 'error')
    expect(toast.current?.id).not.toBe(firstId)
    vi.advanceTimersByTime(9_000)
    expect(toast.current?.text).toBe('同一則')
  })

  it('clear removes the message and cancels its timer', () => {
    const toast = useToastStore()
    toast.push('壞掉了', 'error')
    toast.clear()
    expect(toast.current).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('pushError uses the IPC message when present', () => {
    const toast = useToastStore()
    toast.pushError({ code: 'invalid', message: '名稱不合法' })
    expect(toast.current).toMatchObject({ text: '名稱不合法', kind: 'error' })
  })

  it('pushError falls back for unknown errors', () => {
    const toast = useToastStore()
    toast.pushError(new Error('boom'), '讀取失敗')
    expect(toast.current?.text).toBe('讀取失敗')
    toast.clear()
    toast.pushError(null)
    expect(toast.current?.text).toBe('操作失敗，請再試一次。 Action failed. Try again.')
  })
})
