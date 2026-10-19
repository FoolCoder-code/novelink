import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logError, logInfo } from '@/log'
import { useToastStore } from './toast'

vi.mock('@/log', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  vi.mocked(logInfo).mockClear()
  vi.mocked(logError).mockClear()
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

  it('keeps an error until it is replaced or cleared', () => {
    const toast = useToastStore()
    toast.push('壞掉了', 'error')
    vi.advanceTimersByTime(60 * 60_000)
    expect(toast.current?.text).toBe('壞掉了')
    expect(toast.current?.kind).toBe('error')
  })

  it('keeps info and success until they are replaced or cleared', () => {
    const toast = useToastStore()
    toast.push('已儲存', 'success')
    vi.advanceTimersByTime(60 * 60_000)
    expect(toast.current).toMatchObject({ text: '已儲存', kind: 'success' })

    toast.push('提示', 'info')
    vi.advanceTimersByTime(60 * 60_000)
    expect(toast.current).toMatchObject({ text: '提示', kind: 'info' })
  })

  it('starts with no message', () => {
    expect(useToastStore().current).toBeNull()
  })

  it('replaces the current message', () => {
    const toast = useToastStore()
    toast.push('第一則', 'error')
    toast.push('第二則', 'info')
    expect(toast.current?.text).toBe('第二則')
    expect(toast.current?.kind).toBe('info')
  })

  it('gives each pushed message a new id, even for identical texts', () => {
    const toast = useToastStore()
    toast.push('同一則', 'error')
    const firstId = toast.current?.id
    toast.push('同一則', 'error')
    expect(toast.current?.id).not.toBe(firstId)
    expect(toast.current?.text).toBe('同一則')
  })

  it('records the push time', () => {
    vi.setSystemTime(new Date(2026, 9, 17, 18, 32))
    const toast = useToastStore()
    toast.push('已儲存', 'success')
    expect(toast.current?.at).toBe(new Date(2026, 9, 17, 18, 32).getTime())
  })

  it('clear removes the message', () => {
    const toast = useToastStore()
    toast.push('壞掉了', 'error')
    toast.clear()
    expect(toast.current).toBeNull()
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

  it('forwards error messages to logError', () => {
    useToastStore().push('寫入失敗', 'error')
    expect(logError).toHaveBeenCalledWith('寫入失敗')
    expect(logInfo).not.toHaveBeenCalled()
  })

  it('forwards info and success messages to logInfo', () => {
    const toast = useToastStore()
    toast.push('已儲存', 'success')
    toast.push('提示', 'info')
    expect(logInfo).toHaveBeenNthCalledWith(1, '已儲存')
    expect(logInfo).toHaveBeenNthCalledWith(2, '提示')
    expect(logError).not.toHaveBeenCalled()
  })

  it('forwards pushError messages to logError', () => {
    useToastStore().pushError({ code: 'invalid', message: '名稱不合法' })
    expect(logError).toHaveBeenCalledWith('名稱不合法')
  })
})

describe('toast store asks', () => {
  it('shows one actionable message that carries its actions', () => {
    const toast = useToastStore()
    const onConfirm = vi.fn()
    toast.ask('確認還原？', { confirmLabel: '確認還原', cancelLabel: '取消', onConfirm })
    expect(toast.current?.text).toBe('確認還原？')
    expect(toast.current?.kind).toBe('info')
    expect(toast.current?.action?.confirmLabel).toBe('確認還原')
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('is replaced by the next message', () => {
    const toast = useToastStore()
    toast.ask('確認還原？', { confirmLabel: '確認還原', cancelLabel: '取消', onConfirm: () => {} })
    toast.push('已還原', 'success')
    expect(toast.current?.action).toBeUndefined()
  })
})
