import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UiChoice from './UiChoice.vue'
import UiField from './UiField.vue'

const options = [
  { value: 'blank', label: '空白', desc: '只有一個場景' },
  { value: 'novel', label: '長篇小說', desc: '卷／章／場景' },
  { value: 'short', label: '短篇' },
]
const build = (modelValue = 'blank') => mount(UiChoice, { props: { options, modelValue, label: '範本' }, attachTo: document.body })

describe('UiField', () => {
  it('ties its label to the control by id', () => {
    const field = mount(UiField, { props: { label: '名稱', for: 'np-name' }, slots: { default: '<input id="np-name" />' } })
    expect(field.get('label').attributes('for')).toBe('np-name')
    expect(field.get('label').text()).toBe('名稱')
    expect(field.get('[data-ui="field"]').attributes('data-invalid')).toBeUndefined()
  })

  it('marks itself invalid when asked', () => {
    const field = mount(UiField, { props: { label: '名稱', for: 'x', invalid: true }, slots: { default: '<input id="x" />' } })
    expect(field.get('[data-ui="field"]').attributes('data-invalid')).toBe('true')
  })

  it('names a group of controls with a heading that is not a label', () => {
    const field = mount(UiField, { props: { label: '範本', labelId: 'np-template' }, slots: { default: '<div />' } })
    expect(field.find('label').exists()).toBe(false)
    expect(field.get('#np-template').text()).toBe('範本')
  })
})

describe('UiChoice', () => {
  it('is a radio group in which exactly one option is checked and reachable by Tab', () => {
    const choice = build('novel')
    expect(choice.get('[role="radiogroup"]').attributes('aria-label')).toBe('範本')
    const radios = choice.findAll('[role="radio"]')
    expect(radios.map((r) => r.attributes('aria-checked'))).toEqual(['false', 'true', 'false'])
    expect(radios.map((r) => r.attributes('tabindex'))).toEqual(['-1', '0', '-1'])
    choice.unmount()
  })

  it('shows a name and a description element, and names the radio with both', () => {
    const choice = build()
    const novel = choice.findAll('[role="radio"]')[1]
    expect(novel.get('[data-ui="choice-name"]').text()).toBe('長篇小說')
    expect(novel.get('[data-ui="choice-desc"]').text()).toBe('卷／章／場景')
    expect(novel.attributes('aria-label')).toBe('長篇小說 卷／章／場景')
    expect(choice.findAll('[role="radio"]')[2].find('[data-ui="choice-desc"]').exists()).toBe(false)
    expect(choice.findAll('[role="radio"]')[2].attributes('aria-label')).toBeUndefined()
    choice.unmount()
  })

  it('selects an option when it is clicked', async () => {
    const choice = build()
    await choice.findAll('[role="radio"]')[2].trigger('click')
    expect(choice.emitted('update:modelValue')).toEqual([['short']])
    choice.unmount()
  })

  it.each([
    ['ArrowRight', 'blank', 'novel'],
    ['ArrowDown', 'novel', 'short'],
    ['ArrowRight', 'short', 'blank'],
    ['ArrowLeft', 'blank', 'short'],
    ['ArrowUp', 'novel', 'blank'],
  ])('moves with %s from %s to %s, wrapping at the ends', async (key, from, to) => {
    const choice = build(from)
    await choice.findAll('[role="radio"]')[options.findIndex((o) => o.value === from)].trigger('keydown', { key })
    expect(choice.emitted('update:modelValue')).toEqual([[to]])
    choice.unmount()
  })

  it('ignores other keys', async () => {
    const choice = build()
    await choice.findAll('[role="radio"]')[0].trigger('keydown', { key: 'a' })
    expect(choice.emitted('update:modelValue')).toBeUndefined()
    choice.unmount()
  })

  it('lets an option draw its own body, and names the radio by an element inside it', () => {
    const choice = mount(UiChoice, {
      props: { options: [{ value: 'a', label: '小', nameId: 'name-a' }, { value: 'b', label: '中', nameId: 'name-b' }], modelValue: 'a', label: '大小', describedby: 'note' },
      slots: { option: '<template #option="{ option, checked }"><span :id="option.nameId" class="body">{{ option.label }}{{ checked ? "!" : "" }}</span></template>' },
      attachTo: document.body,
    })
    const radios = choice.findAll('[role="radio"]')
    expect(radios.map((r) => r.find('.body').text())).toEqual(['小!', '中'])
    expect(radios[0].attributes('aria-labelledby')).toBe('name-a')
    expect(choice.get('[role="radiogroup"]').attributes('aria-describedby')).toBe('note')
    choice.unmount()
  })

  it('can be disabled as a whole: nothing is chosen and the group says so', async () => {
    const choice = mount(UiChoice, { props: { options, modelValue: 'blank', label: '範本', disabled: true }, attachTo: document.body })
    expect(choice.get('[role="radiogroup"]').attributes('aria-disabled')).toBe('true')
    for (const radio of choice.findAll('[role="radio"]')) expect(radio.attributes('disabled')).toBeDefined()
    await choice.findAll('[role="radio"]')[1].trigger('click')
    expect(choice.emitted('update:modelValue')).toBeUndefined()
    choice.unmount()
  })
})
