import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useConfirmStore } from '@/stores/confirm'
import { useLanguageStore } from '@/stores/language'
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

  it('shows only the primary text when the secondary language is off', async () => {
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    try {
      const wrapper = mount(ConfirmDialog, { attachTo: document.body })
      const { result, store } = openDialog()
      await flushPromises()
      expect(wrapper.find('h2').text()).toBe('Unsaved changes')
      store.answer('cancel')
      await result
      wrapper.unmount()
    } finally {
      language.setPrimary('zh-Hant')
      language.setSecondary('en')
    }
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

describe('ConfirmDialog request mode', () => {
  const request = { title: '刪除條目 Delete entry', text: '不可復原。', confirmLabel: '刪除 Delete', danger: true }

  it('starts focus on Cancel and resolves true on the confirm button', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const confirm = useConfirmStore()
    const result = confirm.ask(request)
    await flushPromises()
    expect(wrapper.find('h2').text()).toBe('刪除條目 Delete entry')
    expect(document.activeElement?.textContent?.trim()).toBe('取消 Cancel')
    await wrapper.findAll('button')[1].trigger('click')
    await expect(result).resolves.toBe(true)
    expect(confirm.request).toBeNull()
    wrapper.unmount()
  })

  it('treats Escape as cancel', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const result = useConfirmStore().ask(request)
    await flushPromises()
    await wrapper.find('[role="alertdialog"]').trigger('keydown', { key: 'Escape' })
    await expect(result).resolves.toBe(false)
    wrapper.unmount()
  })

  it('keeps confirm disabled until the required text is typed, and clears it per request', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const confirm = useConfirmStore()
    const typedRequest = { ...request, confirmLabel: '刪除群組 Delete group', requireText: '灰港宇宙' }
    const first = confirm.ask(typedRequest)
    await flushPromises()
    const confirmButton = () => wrapper.findAll('button')[1]
    expect(confirmButton().attributes('disabled')).toBeDefined()
    await wrapper.get('input').setValue('灰港')
    expect(confirmButton().attributes('disabled')).toBeDefined()
    await wrapper.get('input').setValue('灰港宇宙')
    expect(confirmButton().attributes('disabled')).toBeUndefined()
    await confirmButton().trigger('click')
    await expect(first).resolves.toBe(true)
    await flushPromises()

    const second = confirm.ask(typedRequest)
    await flushPromises()
    expect(wrapper.get('input').element.value).toBe('')
    expect(confirmButton().attributes('disabled')).toBeDefined()
    confirm.answer(false)
    await expect(second).resolves.toBe(false)
    wrapper.unmount()
  })

  it('offers each choice of a choose request, resolving the one picked, or null on cancel and Escape', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const confirm = useConfirmStore()
    const choices = [
      { value: 'merge', label: '合併 Merge' },
      { value: 'keep', label: '兩份都留 Keep both', disabled: true },
    ]
    const picked = confirm.choose({ title: '加入群組 Join', text: '同名 Same names', choices })
    await flushPromises()
    const buttons = wrapper.findAll('button')
    expect(buttons.map((b) => b.text())).toEqual(['取消 Cancel', '合併 Merge', '兩份都留 Keep both'])
    expect(buttons[2].attributes('disabled')).toBeDefined()
    expect(document.activeElement?.textContent?.trim()).toBe('取消 Cancel')
    await buttons[1].trigger('click')
    await expect(picked).resolves.toBe('merge')

    const cancelled = confirm.choose({ title: 'T', text: 'X', choices })
    await flushPromises()
    await wrapper.findAll('button')[0].trigger('click')
    await expect(cancelled).resolves.toBeNull()
    const escaped = confirm.choose({ title: 'T', text: 'X', choices })
    await flushPromises()
    await wrapper.find('[role="alertdialog"]').trigger('keydown', { key: 'Escape' })
    await expect(escaped).resolves.toBeNull()
    wrapper.unmount()
  })

  it('has no text field for a request without required text', async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body })
    const result = useConfirmStore().ask(request)
    await flushPromises()
    expect(wrapper.find('input').exists()).toBe(false)
    expect(wrapper.findAll('button')[1].attributes('disabled')).toBeUndefined()
    useConfirmStore().answer(false)
    await result
    wrapper.unmount()
  })

  it('lets dialog action buttons wrap inside the dialog instead of overflowing it', () => {
    expect(readRule('.nl-confirm__actions .nl-btn')).toMatch(/max-width:\s*100%/)
    expect(readRule('.nl-confirm__actions .nl-btn')).toMatch(/white-space:\s*normal/)
    expect(readRule('.nl-confirm__actions .nl-btn')).toMatch(/height:\s*auto/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/components/ConfirmDialog.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
