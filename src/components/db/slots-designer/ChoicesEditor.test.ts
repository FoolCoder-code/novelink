import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { Choice } from '@/db/slots'
import ChoicesEditor from './ChoicesEditor.vue'

const choices: Choice[] = [
  { id: 'a', label: '存活' },
  { id: 'b', label: '死亡' },
  { id: 'c', label: '失蹤' },
]

function make(list: Choice[] = choices, disabled = false) {
  return mount(ChoicesEditor, { props: { choices: list, disabled } })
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
    expect(wrapper.find('[aria-label="移除選項 死亡"]').exists()).toBe(true)
  })

  it('appends a new choice with a fresh id and an empty label', async () => {
    const wrapper = make()
    await wrapper.find('.nl-pill__add').trigger('click')
    const [[next]] = wrapper.emitted('update:choices') as [Choice[]][]
    expect(next).toHaveLength(4)
    expect(next.slice(0, 3)).toEqual(choices)
    expect(next[3].label).toBe('')
    expect(next[3].id).toBeTruthy()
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
    expect(wrapper.find('[aria-label="上移"]').attributes('disabled')).toBeDefined()
    await rows(wrapper)[1].find('[aria-label="上移"]').trigger('click')
    await rows(wrapper)[0].find('[aria-label="下移"]').trigger('click')
    expect(wrapper.emitted('update:choices')).toEqual([
      [[choices[1], choices[0], choices[2]]],
      [[choices[1], choices[0], choices[2]]],
    ])
    expect(wrapper.findAll('[aria-label="下移"]')[2].attributes('disabled')).toBeDefined()
  })

  it('removes a choice by its label aria-label', async () => {
    const wrapper = make()
    await wrapper.find('[aria-label="移除選項 死亡"]').trigger('click')
    expect(wrapper.emitted('update:choices')).toEqual([[[choices[0], choices[2]]]])
  })

  it('flags empty labels inline and still emits', async () => {
    const wrapper = make()
    const input = labelInput(wrapper, 0)
    await input.setValue('   ')
    expect(wrapper.emitted('update:choices')).toHaveLength(1)
    await wrapper.setProps({ choices: (wrapper.emitted('update:choices') as Choice[][][])[0][0] })
    expect(labelInput(wrapper, 0).attributes('aria-invalid')).toBe('true')
    const id = input.attributes('aria-describedby') as string
    expect(wrapper.find(`#${id}`).text()).toBe('請輸入選項名稱')
  })

  it('flags duplicate labels on every duplicate row', () => {
    const wrapper = make([
      { id: 'a', label: '甲' },
      { id: 'b', label: ' 甲 ' },
      { id: 'c', label: '乙' },
    ])
    const inputs = wrapper.findAll('input')
    expect(inputs[0].attributes('aria-invalid')).toBe('true')
    expect(inputs[1].attributes('aria-invalid')).toBe('true')
    expect(inputs[2].attributes('aria-invalid')).toBeUndefined()
    expect(wrapper.text()).toContain('選項名稱重複')
  })

  it('emits nothing when disabled', async () => {
    const wrapper = make(choices, true)
    await wrapper.find('.nl-pill__add').trigger('click')
    await labelInput(wrapper, 0).setValue('x')
    await wrapper.find('[aria-label="移除選項 存活"]').trigger('click')
    expect(wrapper.emitted('update:choices')).toBeUndefined()
    expect(wrapper.find('.nl-pill__add').attributes('disabled')).toBeDefined()
  })
})
