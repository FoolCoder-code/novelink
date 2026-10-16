import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { RelationOptions } from '@/db/slots'
import RelationEditor from './RelationEditor.vue'

const typeChoices = [
  { id: 't1', name: '角色 Character' },
  { id: 't2', name: '地點 Location' },
]

function make(options: RelationOptions, disabled = false) {
  return mount(RelationEditor, { props: { options, typeChoices, disabled } })
}

describe('RelationEditor', () => {
  it('lists the type choices with an empty placeholder option', () => {
    const wrapper = make({ targetTypeId: 't2', multiple: false })
    const select = wrapper.find('select')
    expect(wrapper.find('label').attributes('for')).toBe(select.attributes('id'))
    expect(select.findAll('option').map((o) => o.text())).toEqual(['—（請選擇）', '角色 Character', '地點 Location'])
    expect((select.element as HTMLSelectElement).value).toBe('t2')
  })

  it('emits a new object with the chosen target', async () => {
    const options: RelationOptions = { targetTypeId: null, multiple: true }
    const wrapper = make(options)
    await wrapper.find('select').setValue('t1')
    expect(wrapper.emitted('update:options')).toEqual([[{ targetTypeId: 't1', multiple: true }]])
    expect(options.targetTypeId).toBeNull()
  })

  it('emits null when the placeholder is chosen', async () => {
    const wrapper = make({ targetTypeId: 't1', multiple: false })
    await wrapper.find('select').setValue('')
    expect(wrapper.emitted('update:options')).toEqual([[{ targetTypeId: null, multiple: false }]])
  })

  it('shows a disabled option for a target type that is missing', () => {
    const wrapper = make({ targetTypeId: 'gone', multiple: false })
    const missing = wrapper.findAll('option').find((o) => o.text() === '（找不到的類型）')
    expect(missing?.attributes('disabled')).toBeDefined()
    expect(missing?.attributes('value')).toBe('gone')
    expect((wrapper.find('select').element as HTMLSelectElement).value).toBe('gone')
  })

  it('switches single and multiple through the segmented control', async () => {
    const wrapper = make({ targetTypeId: 't1', multiple: false })
    const radios = wrapper.findAll('[role="radio"]')
    expect(radios.map((r) => r.attributes('aria-checked'))).toEqual(['true', 'false'])
    await radios[1].trigger('click')
    expect(wrapper.emitted('update:options')).toEqual([[{ targetTypeId: 't1', multiple: true }]])
  })

  it('emits nothing when disabled', async () => {
    const wrapper = make({ targetTypeId: null, multiple: false }, true)
    await wrapper.find('select').setValue('t1')
    await wrapper.findAll('[role="radio"]')[1].trigger('click')
    expect(wrapper.emitted('update:options')).toBeUndefined()
    expect(wrapper.find('select').attributes('disabled')).toBeDefined()
  })
})
