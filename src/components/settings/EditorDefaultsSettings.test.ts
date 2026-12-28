import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useToastStore } from '@/stores/toast'
import { textareaIndentsEachLine } from '@/utils/textareaIndent'
import EditorDefaultsSettings from './EditorDefaultsSettings.vue'

vi.mock('@/api/registry')
vi.mock('@/utils/textareaIndent', () => ({ textareaIndentsEachLine: vi.fn(() => true) }))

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
  it('shows the stored settings, with no not-active note', async () => {
    const wrapper = await mountCard()
    expect((wrapper.get('#editor-line-height').element as HTMLInputElement).value).toBe('30')
    expect(wrapper.get('#editor-paragraph-indent').attributes('aria-checked')).toBe('true')
    expect(wrapper.text()).not.toContain('尚未啟用')
  })

  it('saves a valid line height', async () => {
    const wrapper = await mountCard()
    const input = wrapper.get('#editor-line-height')
    await input.setValue('26')
    await input.trigger('change')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('editorLineHeight', '26')
    expect(input.attributes('aria-invalid')).toBe('false')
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
    await wrapper.get('#editor-paragraph-indent').trigger('click')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledWith('editorParagraphIndent', 'false')
  })

  it('dims the indent switch with a note where the editor cannot indent every paragraph', async () => {
    vi.mocked(textareaIndentsEachLine).mockReturnValueOnce(false)
    const wrapper = await mountCard()
    const row = wrapper.get('[data-setting="paragraph-indent"]')
    expect(row.attributes('aria-disabled')).toBe('true')
    expect(row.attributes('inert')).toBeDefined()
    const track = wrapper.get('#editor-paragraph-indent')
    expect(track.attributes('aria-checked')).toBe('false')
    expect(track.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('這個系統的編輯框無法逐段縮排')
  })
})
