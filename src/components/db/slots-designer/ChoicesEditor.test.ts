import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import type { Choice } from '@/db/slots'
import { useLanguageStore } from '@/stores/language'
import { useToastStore } from '@/stores/toast'
import ChoicesEditor from './ChoicesEditor.vue'

const choices: Choice[] = [
  { id: 'a', label: '存活' },
  { id: 'b', label: '死亡' },
  { id: 'c', label: '失蹤' },
]

function make(list: Choice[] = choices, disabled = false) {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(ChoicesEditor, { props: { choices: list, disabled }, global: { plugins: [pinia] } })
}

function rows(wrapper: ReturnType<typeof make>) {
  return wrapper.findAll('.choices__row')
}

function labelInput(wrapper: ReturnType<typeof make>, index: number) {
  return wrapper.findAll('input')[index]
}

describe('ChoicesEditor', () => {
  it('renders each choice with a named input and buttons', () => {
    const wrapper = make()
    expect(wrapper.find('[role="group"]').attributes('aria-label')).toBe('選項 Choices')
    expect(rows(wrapper)).toHaveLength(3)
    expect(labelInput(wrapper, 0).element).toHaveProperty('value', '存活')
    expect(labelInput(wrapper, 1).attributes('aria-label')).toBe('選項 2 名稱 Choice 2')
    expect(wrapper.find('[aria-label="移除選項 死亡 Remove choice 死亡"]').exists()).toBe(true)
  })

  it('appends a new choice with a fresh id, then emits once it has a name', async () => {
    const wrapper = make()
    await wrapper.find('[data-ui="chip-button"]').trigger('click')
    expect(wrapper.emitted('update:choices')).toBeUndefined()
    await labelInput(wrapper, 3).setValue('丁')
    const [[next]] = wrapper.emitted('update:choices') as [Choice[]][]
    expect(next).toHaveLength(4)
    expect(next.slice(0, 3)).toEqual(choices)
    expect(next[3].label).toBe('丁')
    expect(['a', 'b', 'c']).not.toContain(next[3].id)
    expect(choices).toHaveLength(3)
  })

  it('renames without changing the id and emits a new array', async () => {
    const wrapper = make()
    await labelInput(wrapper, 1).setValue('亡故')
    const [[next]] = wrapper.emitted('update:choices') as [Choice[]][]
    expect(next).toEqual([choices[0], { id: 'b', label: '亡故' }, choices[2]])
    expect(next).not.toBe(choices)
    expect(choices[1].label).toBe('死亡')
  })

  it('moves a choice up and down, disabling the ends', async () => {
    const wrapper = make()
    expect(wrapper.find('[aria-label="上移 Move up"]').attributes('disabled')).toBeDefined()
    await rows(wrapper)[1].find('[aria-label="上移 Move up"]').trigger('click')
    await wrapper.setProps({ choices: (wrapper.emitted('update:choices') as Choice[][][])[0][0] })
    await rows(wrapper)[0].find('[aria-label="下移 Move down"]').trigger('click')
    expect(wrapper.emitted('update:choices')).toEqual([
      [[choices[1], choices[0], choices[2]]],
      [choices],
    ])
    expect(wrapper.findAll('[aria-label="下移 Move down"]')[2].attributes('disabled')).toBeDefined()
  })

  it('removes a choice by its label aria-label', async () => {
    const wrapper = make()
    await wrapper.find('[aria-label="移除選項 死亡 Remove choice 死亡"]').trigger('click')
    expect(wrapper.emitted('update:choices')).toEqual([[[choices[0], choices[2]]]])
  })

  it('blocks a blank name, marks the row, and shows one toast', async () => {
    const wrapper = make()
    const toast = useToastStore()
    await labelInput(wrapper, 0).setValue('   ')
    expect(wrapper.emitted('update:choices')).toBeUndefined()
    expect(labelInput(wrapper, 0).attributes('aria-invalid')).toBe('true')
    expect(labelInput(wrapper, 1).attributes('aria-invalid')).toBeUndefined()
    expect(toast.current).toMatchObject({ text: '選項名稱不可空白 Option names cannot be empty', kind: 'error' })
  })

  it('blocks a duplicate name after trimming and marks every duplicate row', async () => {
    const wrapper = make()
    const toast = useToastStore()
    await labelInput(wrapper, 1).setValue(' 存活 ')
    expect(wrapper.emitted('update:choices')).toBeUndefined()
    expect(labelInput(wrapper, 0).attributes('aria-invalid')).toBe('true')
    expect(labelInput(wrapper, 1).attributes('aria-invalid')).toBe('true')
    expect(labelInput(wrapper, 2).attributes('aria-invalid')).toBeUndefined()
    expect(toast.current).toMatchObject({ text: '選項名稱不可重複 Option names must be unique', kind: 'error' })
  })

  it('blocks a blank row added with the add button', async () => {
    const wrapper = make()
    await wrapper.find('[data-ui="chip-button"]').trigger('click')
    expect(wrapper.emitted('update:choices')).toBeUndefined()
    expect(rows(wrapper)).toHaveLength(4)
    expect(labelInput(wrapper, 3).attributes('aria-invalid')).toBe('true')
  })

  it('treats names as case-sensitive', async () => {
    const wrapper = make([
      { id: 'a', label: 'Alpha' },
      { id: 'b', label: 'beta' },
    ])
    await labelInput(wrapper, 1).setValue('alpha')
    expect(wrapper.emitted('update:choices')).toEqual([
      [
        [
          { id: 'a', label: 'Alpha' },
          { id: 'b', label: 'alpha' },
        ],
      ],
    ])
  })

  it('emits once the blocked row is fixed or removed', async () => {
    const wrapper = make()
    await labelInput(wrapper, 0).setValue('')
    await labelInput(wrapper, 0).setValue('甲')
    expect(wrapper.emitted('update:choices')).toEqual([[[{ id: 'a', label: '甲' }, choices[1], choices[2]]]])
    expect(labelInput(wrapper, 0).attributes('aria-invalid')).toBeUndefined()
  })

  it('keeps a blocked draft when a move or remove leaves it invalid', async () => {
    const wrapper = make()
    await labelInput(wrapper, 2).setValue('')
    await wrapper.find('[aria-label="移除選項 存活 Remove choice 存活"]').trigger('click')
    expect(wrapper.emitted('update:choices')).toBeUndefined()
    expect(labelInput(wrapper, 1).attributes('aria-invalid')).toBe('true')
  })

  it('emits nothing when disabled', async () => {
    const wrapper = make(choices, true)
    await wrapper.find('[data-ui="chip-button"]').trigger('click')
    await labelInput(wrapper, 0).setValue('x')
    await wrapper.find('[aria-label="移除選項 存活 Remove choice 存活"]').trigger('click')
    expect(wrapper.emitted('update:choices')).toBeUndefined()
    expect(wrapper.find('[data-ui="chip-button"]').attributes('disabled')).toBeDefined()
  })

  it('shows English only when primary is English and secondary is off', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    const wrapper = mount(ChoicesEditor, { props: { choices }, global: { plugins: [pinia] } })
    expect(wrapper.find('[role="group"]').attributes('aria-label')).toBe('Choices')
    expect(wrapper.find('[data-ui="chip-button"]').text()).toBe('Add choice')
    language.setPrimary('zh-Hant')
    language.setSecondary('en')
  })
})
