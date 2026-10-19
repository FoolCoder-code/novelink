import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import { useToastStore } from '@/stores/toast'
import StatusMessage from './StatusMessage.vue'

vi.mock('@/log', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 9, 17, 18, 32))
})

afterEach(() => {
  vi.useRealTimers()
})

function mountMessage() {
  return mount(StatusMessage)
}

describe('StatusMessage', () => {
  it('keeps both live regions mounted with no button when empty', () => {
    const w = mountMessage()
    expect(w.get('[role="alert"]').text()).toBe('')
    expect(w.get('[role="status"]').text()).toBe('')
    expect(w.find('button').exists()).toBe(false)
  })

  it('shows only the primary label when the secondary language is off', () => {
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    try {
      useToastStore().push('Write failed', 'error')
      expect(mountMessage().get('[role="alert"] button').text()).toBe('Error:Write failed · 18:32')
    } finally {
      language.setPrimary('zh-Hant')
      language.setSecondary('en')
    }
  })

  it('shows an error with a text label inside the alert region', () => {
    useToastStore().push('寫入失敗', 'error')
    const w = mountMessage()
    const button = w.get('[role="alert"] button')
    expect(button.text()).toBe('錯誤： Error:寫入失敗 · 18:32')
    expect(button.classes()).toContain('nl-status-message__button--error')
    expect(w.find('[role="status"] button').exists()).toBe(false)
  })

  it('shows info without a label in the status region', () => {
    useToastStore().push('提示訊息', 'info')
    const w = mountMessage()
    const button = w.get('[role="status"] button')
    expect(button.text()).toBe('提示訊息 · 18:32')
    expect(w.find('.nl-status-message__label').exists()).toBe(false)
    expect(w.find('[role="alert"] button').exists()).toBe(false)
  })

  it('shows success with the 完成 label in the status region', () => {
    useToastStore().push('已儲存', 'success')
    const w = mountMessage()
    expect(w.get('[role="status"] button').text()).toBe('完成： Done:已儲存 · 18:32')
    expect(w.get('.nl-status-message__label').text()).toBe('完成： Done:')
  })

  it('puts the full text in title and a dismiss aria-label', () => {
    useToastStore().push('很長很長的錯誤訊息', 'error')
    const button = mountMessage().get('button')
    expect(button.attributes('title')).toBe('很長很長的錯誤訊息')
    expect(button.attributes('aria-label')).toBe('清除訊息 Dismiss message')
    expect(button.attributes('type')).toBe('button')
  })

  it('applies the ellipsis hook to the message text', () => {
    useToastStore().push('長訊息', 'error')
    expect(mountMessage().find('.nl-status-message__text').exists()).toBe(true)
  })

  it('clears the message when dismissed', async () => {
    const toast = useToastStore()
    toast.push('寫入失敗', 'error')
    const w = mountMessage()
    await w.get('button').trigger('click')
    expect(toast.current).toBeNull()
    expect(w.find('button').exists()).toBe(false)
  })

  it('shows the push time as 24-hour HH:MM with a bilingual title', () => {
    vi.setSystemTime(new Date(2026, 9, 17, 9, 5))
    useToastStore().push('已儲存', 'success')
    const time = mountMessage().get('.nl-status-message__time')
    expect(time.text()).toBe('· 09:05')
    expect(time.attributes('title')).toBe('時間 Time')
  })

  it('shows nothing until a message is pushed', () => {
    expect(mountMessage().find('.nl-status-message__time').exists()).toBe(false)
  })

  it('keeps the message after a long time with no auto-dismiss', async () => {
    useToastStore().push('寫入失敗', 'error')
    const w = mountMessage()
    vi.advanceTimersByTime(24 * 60 * 60_000)
    await w.vm.$nextTick()
    expect(w.get('[role="alert"] button').text()).toBe('錯誤： Error:寫入失敗 · 18:32')
  })

  it('replaces the message and its time when a new one is pushed', async () => {
    const toast = useToastStore()
    toast.push('第一則', 'error')
    const w = mountMessage()
    vi.setSystemTime(new Date(2026, 9, 17, 20, 1))
    toast.push('第二則', 'info')
    await w.vm.$nextTick()
    expect(w.find('[role="alert"] button').exists()).toBe(false)
    expect(w.get('[role="status"] button').text()).toBe('第二則 · 20:01')
  })

  it('asks with confirm and cancel buttons in the status region', () => {
    useToastStore().ask('確認還原至 10-18 20:15？', { confirmLabel: '確認還原', cancelLabel: '取消', onConfirm: () => {} })
    const w = mountMessage()
    expect(w.get('[role="status"]').text()).toContain('確認還原至 10-18 20:15？')
    const buttons = w.findAll('[role="status"] button').map((b) => b.text())
    expect(buttons).toEqual(['確認還原', '取消'])
    expect(w.find('[role="alert"] button').exists()).toBe(false)
  })

  it('runs the confirm action once and clears the message', async () => {
    const toast = useToastStore()
    const onConfirm = vi.fn()
    toast.ask('確認還原？', { confirmLabel: '確認還原', cancelLabel: '取消', onConfirm })
    const w = mountMessage()
    await w.get('[role="status"] button').trigger('click')
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(toast.current).toBeNull()
  })

  it('clears without running the action on cancel', async () => {
    const toast = useToastStore()
    const onConfirm = vi.fn()
    toast.ask('確認還原？', { confirmLabel: '確認還原', cancelLabel: '取消', onConfirm })
    const w = mountMessage()
    await w.findAll('[role="status"] button')[1]!.trigger('click')
    expect(onConfirm).not.toHaveBeenCalled()
    expect(toast.current).toBeNull()
  })

  it('clears without running the action on Escape', async () => {
    const toast = useToastStore()
    const onConfirm = vi.fn()
    toast.ask('確認還原？', { confirmLabel: '確認還原', cancelLabel: '取消', onConfirm })
    const w = mountMessage()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await w.vm.$nextTick()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(toast.current).toBeNull()
  })

  it('leaves Escape alone when no action is asked', () => {
    useToastStore().push('已儲存', 'success')
    const w = mountMessage()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(w.get('[role="status"] button').text()).toContain('已儲存')
  })

  it('drops the buttons when another message replaces the ask', async () => {
    const toast = useToastStore()
    toast.ask('確認還原？', { confirmLabel: '確認還原', cancelLabel: '取消', onConfirm: () => {} })
    const w = mountMessage()
    toast.push('第二則', 'info')
    await w.vm.$nextTick()
    expect(w.findAll('[role="status"] button')).toHaveLength(1)
    expect(w.get('[role="status"] button').text()).toContain('第二則')
  })
})
