import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { defaultOptions, type Options } from '@/db/slots'
import { useLanguageStore } from '@/stores/language'
import SlotInspector from './SlotInspector.vue'
import type { DraftRow } from './useSlotsDraft'

const EditorStub = defineComponent({
  name: 'SlotOptionsEditor',
  props: ['kind', 'options', 'typeChoices', 'disabled'],
  emits: ['update:options'],
  render() {
    return h('div', { class: 'editor-stub', 'data-kind': this.kind, 'data-count': this.typeChoices?.length ?? 0 })
  },
})

const typeChoices = [
  { id: 't1', name: '角色' },
  { id: 't2', name: '勢力' },
]

const saved: DraftRow = {
  key: 's1',
  id: 's1',
  name: '全名',
  kind: 'TEXT',
  required: true,
  showInList: false,
  options: {},
  origin: 'own',
}

const fresh: DraftRow = {
  key: 'new-1',
  id: null,
  name: '新欄位',
  kind: 'SELECT',
  required: false,
  showInList: true,
  options: defaultOptions('SELECT'),
  origin: 'own',
}

beforeEach(() => {
  setActivePinia(createPinia())
})

function mountInspector(props: Partial<{ row: DraftRow | null; error: string; disabled: boolean }> = {}) {
  return mount(SlotInspector, {
    props: { row: saved, typeChoices, ...props },
    global: { stubs: { SlotOptionsEditor: EditorStub } },
  })
}

describe('SlotInspector', () => {
  it('shows a hint when no row is selected', () => {
    const wrapper = mountInspector({ row: null })
    expect(wrapper.text()).toContain('選擇左側欄位以編輯')
    expect(wrapper.find('input').exists()).toBe(false)
  })

  it('shows the slot name and kind badge in the heading', () => {
    const wrapper = mountInspector()
    expect(wrapper.find('h2').text()).toContain('全名')
    expect(wrapper.find('h2 .nl-tag').text()).toBe('TEXT')
  })

  it('shows the name in a required input and emits name updates', async () => {
    const wrapper = mountInspector()
    const input = wrapper.find('input[type="text"]')
    expect(input.attributes('required')).toBeDefined()
    expect((input.element as HTMLInputElement).value).toBe('全名')
    await input.setValue('姓名')
    expect(wrapper.emitted('update')).toEqual([[{ name: '姓名' }]])
  })

  it('shows a name error with aria-invalid and text', () => {
    const wrapper = mountInspector({ error: '請輸入欄位名稱' })
    const input = wrapper.find('input[type="text"]')
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(wrapper.find('.nl-help--error').text()).toBe('請輸入欄位名稱')
  })

  it('lists every kind in the type select', () => {
    const wrapper = mountInspector()
    const options = wrapper.findAll('select option').map((o) => o.text())
    expect(options).toHaveLength(11)
    expect(options).toContain('MULTI-SELECT')
    expect(options).toContain('LONG TEXT')
  })

  it('locks the kind select for a saved row and explains it in an info tip', () => {
    const wrapper = mountInspector()
    const select = wrapper.find('select')
    expect(select.attributes('disabled')).toBeDefined()
    expect(wrapper.get('.info-tip button').attributes('aria-label')).toBe('說明 Info')
    expect(wrapper.get('[role="tooltip"]').text()).toBe('類型建立後無法更改 Kind cannot change')
  })

  it('enables the kind select for a new row', async () => {
    const wrapper = mountInspector({ row: fresh })
    const select = wrapper.find('select')
    expect(select.attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).not.toContain('類型建立後無法更改')
    await select.setValue('NUMBER')
    expect(wrapper.emitted('update')).toEqual([
      [{ kind: 'NUMBER', options: { integer: false, min: null, max: null, unit: null } }],
    ])
  })

  it('does not emit when the kind select keeps the same kind', async () => {
    const wrapper = mountInspector({ row: fresh })
    await wrapper.find('select').trigger('change')
    expect(wrapper.emitted('update')).toBeUndefined()
  })

  it('embeds the options editor with the row kind, options and type choices', () => {
    const wrapper = mountInspector({ row: fresh })
    const stub = wrapper.find('.editor-stub')
    expect(stub.attributes('data-kind')).toBe('SELECT')
    expect(stub.attributes('data-count')).toBe('2')
  })

  it('emits the options from the editor as an update', () => {
    const wrapper = mountInspector({ row: fresh })
    const editor = wrapper.findComponent(EditorStub)
    const options: Options = { choices: [{ id: 'a', label: '存活' }] }
    editor.vm.$emit('update:options', options)
    expect(wrapper.emitted('update')).toEqual([[{ options }]])
  })

  it('renders required and show-in-list as switches reflecting their state', () => {
    const wrapper = mountInspector()
    const switches = wrapper.findAll('[role="switch"]')
    expect(switches).toHaveLength(2)
    expect(switches[0].attributes('aria-checked')).toBe('true')
    expect(switches[1].attributes('aria-checked')).toBe('false')
    expect(wrapper.text()).toContain('必填 Required')
    expect(wrapper.text()).toContain('顯示於條目列表 Show in list')
  })

  it('toggles a switch by emitting the flipped flag', async () => {
    const wrapper = mountInspector()
    const switches = wrapper.findAll('[role="switch"]')
    await switches[0].trigger('click')
    await switches[1].trigger('click')
    expect(wrapper.emitted('update')).toEqual([[{ required: false }], [{ showInList: true }]])
  })

  it('requires a second confirmation before deleting', async () => {
    const wrapper = mountInspector()
    const remove = wrapper.findAll('button').find((b) => b.text() === '刪除欄位 Delete field')!
    await remove.trigger('click')
    expect(wrapper.emitted('delete')).toBeUndefined()
    expect(wrapper.text()).toContain('確定刪除？會一併刪除所有條目在此欄位的值。')
    await wrapper.findAll('button').find((b) => b.text() === '確定 Confirm')!.trigger('click')
    expect(wrapper.emitted('delete')).toHaveLength(1)
  })

  it('cancels the delete confirmation', async () => {
    const wrapper = mountInspector()
    await wrapper.findAll('button').find((b) => b.text() === '刪除欄位 Delete field')!.trigger('click')
    await wrapper.findAll('button').find((b) => b.text() === '取消 Cancel')!.trigger('click')
    expect(wrapper.emitted('delete')).toBeUndefined()
    expect(wrapper.findAll('button').some((b) => b.text() === '刪除欄位 Delete field')).toBe(true)
  })

  it('drops the delete confirmation when the selected row changes', async () => {
    const wrapper = mountInspector()
    await wrapper.findAll('button').find((b) => b.text() === '刪除欄位 Delete field')!.trigger('click')
    await wrapper.setProps({ row: fresh })
    expect(wrapper.text()).not.toContain('確定刪除？')
  })

  it('disables every control when disabled', () => {
    const wrapper = mountInspector({ row: fresh, disabled: true })
    expect(wrapper.find('input').attributes('disabled')).toBeDefined()
    expect(wrapper.find('select').attributes('disabled')).toBeDefined()
    for (const sw of wrapper.findAll('[role="switch"]')) expect(sw.attributes('disabled')).toBeDefined()
    expect(wrapper.find('.si__danger').attributes('disabled')).toBeDefined()
  })
})

describe('SlotInspector language', () => {
  it('shows English only when primary is English and secondary is off', () => {
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    const wrapper = mountInspector()
    expect(wrapper.find('aside').attributes('aria-label')).toBe('Inspector')
    expect(wrapper.find('label').text()).toBe('Name')
    expect(wrapper.text()).toContain('Required')
    language.setPrimary('zh-Hant')
    language.setSecondary('en')
  })
})
