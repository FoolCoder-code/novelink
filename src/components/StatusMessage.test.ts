import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { useLanguageStore } from '@/stores/language'
import { useToastStore } from '@/stores/toast'
import StatusMessage from './StatusMessage.vue'

beforeEach(() => {
  setActivePinia(createPinia())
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
      expect(mountMessage().get('[role="alert"] button').text()).toBe('Error:Write failed')
    } finally {
      language.setPrimary('zh-Hant')
      language.setSecondary('en')
    }
  })

  it('shows an error with a text label inside the alert region', () => {
    useToastStore().push('寫入失敗', 'error')
    const w = mountMessage()
    const button = w.get('[role="alert"] button')
    expect(button.text()).toBe('錯誤： Error:寫入失敗')
    expect(button.classes()).toContain('nl-status-message__button--error')
    expect(w.find('[role="status"] button').exists()).toBe(false)
  })

  it('shows info without a label in the status region', () => {
    useToastStore().push('提示訊息', 'info')
    const w = mountMessage()
    const button = w.get('[role="status"] button')
    expect(button.text()).toBe('提示訊息')
    expect(w.find('.nl-status-message__label').exists()).toBe(false)
    expect(w.find('[role="alert"] button').exists()).toBe(false)
  })

  it('shows success with the 完成 label in the status region', () => {
    useToastStore().push('已儲存', 'success')
    const w = mountMessage()
    expect(w.get('[role="status"] button').text()).toBe('完成： Done:已儲存')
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
})
