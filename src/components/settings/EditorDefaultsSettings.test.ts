import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import EditorDefaultsSettings from './EditorDefaultsSettings.vue'

vi.mock('@/api/registry')

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

async function mountCard() {
  const wrapper = mount(EditorDefaultsSettings, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

describe('EditorDefaultsSettings', () => {
  it('shows the stored defaults and the not-active note', async () => {
    const wrapper = await mountCard()
    expect((wrapper.get('#editor-line-height').element as HTMLInputElement).value).toBe('30')
    expect((wrapper.get('#editor-paragraph-indent').element as HTMLInputElement).checked).toBe(true)
    expect(wrapper.get('#editor-autosave').text()).toContain('每 5 秒 Every 5 s')
    expect(wrapper.text()).toContain('尚未啟用 Not active yet')
  })

  it('is one panel with its note in the foot', async () => {
    const wrapper = await mountCard()
    expect(wrapper.find('[data-ui="panel"]').exists()).toBe(true)
    expect(wrapper.get('[data-ui="panel-foot"]').text()).toContain('尚未啟用 Not active yet')
  })

  it('saves a valid line height', async () => {
    const wrapper = await mountCard()
    const input = wrapper.get('#editor-line-height')
    await input.setValue('26')
    await input.trigger('change')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('editorLineHeight', '26')
    expect(input.attributes('aria-invalid')).not.toBe('true')
  })

  it('marks an out-of-range line height and shows one toast without saving', async () => {
    const wrapper = await mountCard()
    const input = wrapper.get('#editor-line-height')
    await input.setValue('99')
    await input.trigger('change')
    await flushPromises()
    expect(setSetting).not.toHaveBeenCalledWith('editorLineHeight', expect.anything())
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(useToastStore().current?.text).toContain('16')
  })

  it('toggles paragraph indent and saves it', async () => {
    const wrapper = await mountCard()
    await wrapper.get('#editor-paragraph-indent').setValue(false)
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('editorParagraphIndent', 'false')
  })
})
