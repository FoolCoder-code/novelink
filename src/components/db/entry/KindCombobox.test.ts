import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import { ref } from 'vue'
import KindCombobox from './KindCombobox.vue'
import { useKindSuggest } from './useKindSuggest'

function suggestWith(typed: string) {
  const suggest = useKindSuggest('p', ref(['隸屬', '隸屬於', '同伴']), ref(''))
  suggest.openKinds('k1')
  suggest.setKindText('k1', typed)
  return suggest
}

function mountCombobox(suggest: ReturnType<typeof suggestWith>, props: { invalid?: boolean; modelValue?: string } = {}) {
  return mount(KindCombobox, {
    props: { suggest, suggestKey: 'k1', modelValue: '隸', inputClass: 'nl-input rt__kind', invalid: false, ...props },
  })
}

describe('KindCombobox', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('lists the kinds that contain the typed text and links them to the input', () => {
    const wrapper = mountCombobox(suggestWith('隸'))
    const input = wrapper.find('input')
    const options = wrapper.findAll('[role="option"]')
    expect(options.map((o) => o.text())).toEqual(['隸屬', '隸屬於'])
    expect(input.attributes('aria-expanded')).toBe('true')
    expect(input.attributes('aria-controls')).toBe(wrapper.find('[role="listbox"]').attributes('id'))
  })

  it('marks the active option and the invalid field', () => {
    const suggest = suggestWith('隸')
    suggest.moveKindActive('k1', 1)
    const wrapper = mountCombobox(suggest, { invalid: true })
    expect(wrapper.find('[role="option"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.find('input').attributes('aria-invalid')).toBe('true')
  })

  it('emits the pick of a suggestion on mouse press', async () => {
    const wrapper = mountCombobox(suggestWith('隸'))
    await wrapper.find('[role="option"]').trigger('mousedown')
    expect(wrapper.emitted('pick')).toEqual([['隸屬']])
  })

  it('forwards input, change and key events to the parent', async () => {
    const wrapper = mountCombobox(suggestWith('隸'))
    await wrapper.find('input').trigger('input')
    await wrapper.find('input').trigger('change')
    await wrapper.find('input').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('input')).toHaveLength(1)
    expect(wrapper.emitted('change')).toHaveLength(1)
    expect(wrapper.emitted('keydown')).toHaveLength(1)
  })

  it('hides the list when nothing matches', () => {
    const wrapper = mountCombobox(suggestWith('無'))
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(wrapper.find('input').attributes('aria-expanded')).toBe('false')
  })
})
