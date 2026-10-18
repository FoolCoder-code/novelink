import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { useEditorFontSizeStore } from '@/stores/editorFontSize'
import { useLanguageStore } from '@/stores/language'
import EditorFontSizeSwitch from './EditorFontSizeSwitch.vue'

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  useLanguageStore()
})

const radios = (w: ReturnType<typeof mount>) => w.findAll('[role="radio"]')

describe('EditorFontSizeSwitch', () => {
  it('renders four named radios in a labelled radiogroup, with the medium step checked', () => {
    const w = mount(EditorFontSizeSwitch)
    expect(radios(w).map((r) => r.find('.nl-editor-font__name').text())).toEqual([
      '小 Small',
      '中 Medium',
      '大 Large',
      '特大 Extra large',
    ])
    expect(w.get('#settings-editor-font-size').text()).toBe('編輯器字體大小 Editor font size')
    expect(w.get('[role="radiogroup"]').attributes('aria-labelledby')).toBe('settings-editor-font-size')
    expect(radios(w)[1]!.attributes('aria-checked')).toBe('true')
    expect(radios(w)[0]!.attributes('aria-checked')).toBe('false')
  })

  it('shows each prose size in pixels and previews it at that size', () => {
    const w = mount(EditorFontSizeSwitch)
    expect(w.findAll('.nl-editor-font__px').map((p) => p.text())).toEqual(['15px', '17px', '19px', '21px'])
    expect(w.findAll('.nl-editor-font__sample').map((s) => s.attributes('style'))).toEqual([
      'font-size: 15px;',
      'font-size: 17px;',
      'font-size: 19px;',
      'font-size: 21px;',
    ])
  })

  it('selecting a step publishes it to the editor variables at once', async () => {
    const w = mount(EditorFontSizeSwitch)
    const store = useEditorFontSizeStore()
    await radios(w)[3]!.trigger('click')
    await nextTick()
    expect(store.choice).toBe('extraLarge')
    expect(document.documentElement.style.getPropertyValue('--editor-font-size')).toBe('21px')
    expect(radios(w)[3]!.attributes('aria-checked')).toBe('true')
    expect(radios(w)[1]!.attributes('aria-checked')).toBe('false')
  })

  it('arrow keys move the selection and wrap around', async () => {
    const w = mount(EditorFontSizeSwitch)
    const store = useEditorFontSizeStore()
    await radios(w)[1]!.trigger('keydown', { key: 'ArrowLeft' })
    expect(store.choice).toBe('small')
    await radios(w)[0]!.trigger('keydown', { key: 'ArrowLeft' })
    expect(store.choice).toBe('extraLarge')
  })

  it('has no primary button', () => {
    expect(mount(EditorFontSizeSwitch).find('.nl-btn--primary').exists()).toBe(false)
  })
})
