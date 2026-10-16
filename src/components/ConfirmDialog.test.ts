import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDirtyStore } from '@/stores/dirty'
import ConfirmDialog from './ConfirmDialog.vue'

function openDialog() {
  const store = useDirtyStore()
  store.register('a', { save: vi.fn(() => Promise.resolve()), discard: vi.fn() })
  store.setDirty('a', true)
  const result = store.confirmDiscard()
  return { store, result }
}

beforeEach(() => {
  setActivePinia(createPinia())
  document.body.innerHTML = ''
})

describe('ConfirmDialog', () => {
  it('renders nothing while no change is pending', () => {
    const wrapper = mount(ConfirmDialog)
    expect(wrapper.find('[role="alertdialog"]').exists()).toBe(false)
  })

  it('shows an accessible alert dialog with three buttons', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const { result, store } = openDialog()
    await flushPromises()
    const dialog = wrapper.find('[role="alertdialog"]')
    expect(dialog.attributes('aria-modal')).toBe('true')
    expect(wrapper.find('h2').text()).toBe('有未儲存的變更 Unsaved changes')
    expect(wrapper.text()).toContain('離開前要儲存目前的變更嗎？')
    const buttons = wrapper.findAll('button')
    expect(buttons.map((b) => b.text())).toEqual(['取消 Cancel', '捨棄 Discard', '儲存 Save'])
    expect(wrapper.findAll('.nl-btn--primary')).toHaveLength(1)
    store.answer('cancel')
    await result
    wrapper.unmount()
  })

  it('starts focus on Cancel', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const { result, store } = openDialog()
    await flushPromises()
    expect(document.activeElement?.textContent?.trim()).toBe('取消 Cancel')
    store.answer('cancel')
    await result
    wrapper.unmount()
  })

  it('treats Escape as cancel', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const { result } = openDialog()
    await flushPromises()
    await wrapper.find('[role="alertdialog"]').trigger('keydown', { key: 'Escape' })
    await expect(result).resolves.toBe(false)
    wrapper.unmount()
  })

  it('answers save, discard and cancel from the buttons', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const first = openDialog()
    await flushPromises()
    await wrapper.findAll('button')[2].trigger('click')
    await expect(first.result).resolves.toBe(true)
    await flushPromises()

    const second = openDialog()
    await flushPromises()
    await wrapper.findAll('button')[1].trigger('click')
    await expect(second.result).resolves.toBe(true)
    await flushPromises()

    const third = openDialog()
    await flushPromises()
    await wrapper.findAll('button')[0].trigger('click')
    await expect(third.result).resolves.toBe(false)
    wrapper.unmount()
  })

  it('traps Tab inside the dialog', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const { result, store } = openDialog()
    await flushPromises()
    const buttons = wrapper.findAll('button')
    buttons[2].element.focus()
    await wrapper.find('[role="alertdialog"]').trigger('keydown', { key: 'Tab' })
    expect(document.activeElement).toBe(buttons[0].element)
    buttons[0].element.focus()
    await wrapper.find('[role="alertdialog"]').trigger('keydown', { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(buttons[2].element)
    store.answer('cancel')
    await result
    wrapper.unmount()
  })

  it('returns focus to the previously focused element when closed', async () => {
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const { result, store } = openDialog()
    await flushPromises()
    expect(document.activeElement).not.toBe(outside)
    store.answer('cancel')
    await result
    await flushPromises()
    expect(document.activeElement).toBe(outside)
    wrapper.unmount()
    outside.remove()
  })
})
