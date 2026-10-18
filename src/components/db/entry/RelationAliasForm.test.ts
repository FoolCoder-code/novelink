import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import RelationAliasForm from './RelationAliasForm.vue'

function mountForm(props: { modelValue?: string; invalid?: boolean } = {}) {
  return mount(RelationAliasForm, { props: { modelValue: undefined, invalid: false, ...props } })
}

describe('RelationAliasForm', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('shows the draft and marks an invalid field', () => {
    const input = mountForm({ modelValue: '新稱', invalid: true }).find('input')
    expect((input.element as HTMLInputElement).value).toBe('新稱')
    expect(input.attributes('aria-invalid')).toBe('true')
  })

  it('emits each typed value and an edit', async () => {
    const wrapper = mountForm({ modelValue: '' })
    await wrapper.find('input').setValue('母')
    expect(wrapper.emitted('update:modelValue')).toEqual([['母']])
    expect(wrapper.emitted('edit')).toHaveLength(1)
  })

  it('emits submit from the Add button without a page reload', async () => {
    const wrapper = mountForm({ modelValue: '母' })
    await wrapper.find('form').trigger('submit')
    expect(wrapper.emitted('submit')).toHaveLength(1)
  })
})
