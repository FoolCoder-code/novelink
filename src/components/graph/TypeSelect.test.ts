import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TypeSelect from './TypeSelect.vue'

const types = [
  { id: 'item', name: '物品', color: 'entity-item', shape: 'triangle' },
  { id: 'char', name: '角色', color: 'entity-character', shape: 'circle' },
]
beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})
const mountSelect = (modelValue: string | null = null) => mount(TypeSelect, { attachTo: document.body, props: { modelValue, types, label: '主要顯示類型' } })
type Select = ReturnType<typeof mountSelect>
const press = (wrapper: Select, key: string) => wrapper.find('button').trigger('keydown', { key })
const options = (wrapper: Select) => wrapper.findAll('[role="option"]')

describe('TypeSelect', () => {
  it('shows the shape of each type and of the picked one, and none for "none"', async () => {
    const wrapper = mountSelect('char')
    expect(wrapper.find('button svg').exists()).toBe(true)
    await wrapper.find('button').trigger('click')
    expect(options(wrapper).map((o) => [o.text(), o.find('svg').exists(), o.attributes('aria-selected')])).toEqual([['無', false, 'false'], ['物品', true, 'false'], ['角色', true, 'true']])
  })

  it('picks with the pointer and closes', async () => {
    const wrapper = mountSelect('char')
    await wrapper.find('button').trigger('click')
    await options(wrapper)[0].trigger('click')
    expect(wrapper.emitted('update:modelValue')).toEqual([[null]])
    expect(options(wrapper)).toHaveLength(0)
  })

  it('picks with the keyboard, from the current one on', async () => {
    const wrapper = mountSelect('item')
    await press(wrapper, 'ArrowDown')
    expect(wrapper.find('button').attributes('aria-activedescendant')).toBe(options(wrapper)[1].attributes('id'))
    await press(wrapper, 'ArrowDown')
    await press(wrapper, 'ArrowDown')
    await press(wrapper, 'Enter')
    expect(wrapper.emitted('update:modelValue')).toEqual([['char']])
  })

  it('closes on Escape without picking, and keeps the key from the page', async () => {
    const wrapper = mountSelect('item')
    const page = vi.fn()
    window.addEventListener('keydown', page)
    await wrapper.find('button').trigger('click')
    await press(wrapper, 'Escape')
    expect(options(wrapper)).toHaveLength(0)
    expect(page).not.toHaveBeenCalled()
    await press(wrapper, 'Escape')
    expect(page).toHaveBeenCalledTimes(1)
    window.removeEventListener('keydown', page)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('closes when it loses the focus', async () => {
    const wrapper = mountSelect()
    await wrapper.find('button').trigger('click')
    await wrapper.find('button').trigger('blur')
    expect(options(wrapper)).toHaveLength(0)
  })
})
