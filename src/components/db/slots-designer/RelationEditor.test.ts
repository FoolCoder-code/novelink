import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import type { RelationOptions } from '@/db/slots'
import { useLanguageStore } from '@/stores/language'
import RelationEditor from './RelationEditor.vue'
import UiChoice from '@/ui/UiChoice.vue'

const typeChoices = [
  { id: 't1', name: '角色 Character' },
  { id: 't2', name: '地點 Location' },
]

beforeEach(() => {
  setActivePinia(createPinia())
})

function make(options: RelationOptions, disabled = false) {
  return mount(RelationEditor, { props: { options, typeChoices, disabled } })
}

describe('RelationEditor', () => {
  it('lists the type choices with an empty placeholder option', () => {
    const wrapper = make({ targetTypeId: 't2', multiple: false })
    const select = wrapper.find('select')
    expect(wrapper.find('label').attributes('for')).toBe(select.attributes('id'))
    expect(select.findAll('option').map((o) => o.text())).toEqual(['—（請選擇） — (select)', '角色 Character', '地點 Location'])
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
    const missing = wrapper.findAll('option').find((o) => o.text() === '（找不到的類型） (type not found)')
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

describe('RelationEditor language', () => {
  it('shows English only when primary is English and secondary is off', () => {
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    const wrapper = make({ targetTypeId: null, multiple: false })
    expect(wrapper.find('label').text()).toBe('Target type')
    expect(wrapper.find('[role="radiogroup"]').attributes('aria-label')).toBe('Count')
    expect(wrapper.text()).toContain('Single')
    language.setPrimary('zh-Hant')
    language.setSecondary('en')
  })

  it('locks the target type and count of participants and says why', () => {
    const wrapper = mount(RelationEditor, {
      props: { options: { targetTypeId: 't1', multiple: true }, typeChoices, lockedFields: ['targetTypeId', 'multiple'] },
    })
    expect(wrapper.find('select').attributes('disabled')).toBeDefined()
    expect(wrapper.findComponent(UiChoice).props('disabled')).toBe(true)
    expect(wrapper.find('.relation__note').text()).toBe('系統欄位已固定此設定 This setting is fixed for a system field')
  })

  it('locks only the target type of place and keeps its count editable', async () => {
    const wrapper = mount(RelationEditor, {
      props: { options: { targetTypeId: 't2', multiple: false }, typeChoices, lockedFields: ['targetTypeId'] },
    })
    expect(wrapper.find('select').attributes('disabled')).toBeDefined()
    expect(wrapper.findComponent(UiChoice).props('disabled')).toBe(false)
    await wrapper.findComponent(UiChoice).vm.$emit('update:model-value', 'multiple')
    expect(wrapper.emitted('update:options')).toEqual([[{ targetTypeId: 't2', multiple: true }]])
  })
})
