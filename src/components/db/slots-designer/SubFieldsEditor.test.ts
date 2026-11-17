import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vitest'
import type { SubField } from '@/db/slots'
import { useLanguageStore } from '@/stores/language'
import SubFieldsEditor from './SubFieldsEditor.vue'

const fields: SubField[] = [
  { id: 'f1', name: '日期', kind: 'DATE', options: { rulesetId: 'gregorian' } },
  { id: 'f2', name: '狀態', kind: 'SELECT', options: { choices: [{ id: 'c1', label: '存活' }] } },
  { id: 'f3', name: '物品', kind: 'RELATION', options: { targetTypeId: null, multiple: false } },
]

const typeChoices = [{ id: 't1', name: '物品 Items' }]

function make(list: SubField[] = fields, disabled = false) {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(SubFieldsEditor, {
    props: { fields: list, label: '欄位 Columns', typeChoices, disabled },
    global: { plugins: [pinia] },
  })
}

function emitted(wrapper: ReturnType<typeof make>): SubField[][] {
  return (wrapper.emitted('update:fields') ?? []).map((args) => args[0] as SubField[])
}

function nameInput(wrapper: ReturnType<typeof make>, index: number) {
  return wrapper.findAll('input[data-ui="input"]')[index]
}

describe('SubFieldsEditor', () => {
  it('renders a named group with each field name and kind', () => {
    const wrapper = make()
    expect(wrapper.find('[role="group"]').attributes('aria-label')).toBe('欄位 Columns')
    expect(wrapper.findAll('.subfields__item')).toHaveLength(3)
    expect(nameInput(wrapper, 0).element).toHaveProperty('value', '日期')
    const kind = wrapper.find('select.subfields__kind').element as HTMLSelectElement
    expect(kind.value).toBe('DATE')
    expect(wrapper.find('select.subfields__kind').findAll('option').map((o) => o.text())).toEqual([
      'TEXT',
      'NUMBER',
      'DATE',
      'SELECT',
      'RELATION',
    ])
  })

  it('appends a TEXT field with a fresh id and empty options', async () => {
    const wrapper = make()
    await wrapper.find('.subfields > [data-ui="chip-button"]').trigger('click')
    const [next] = emitted(wrapper)
    expect(next).toHaveLength(4)
    expect(next[3]).toEqual({ id: expect.any(String), name: '', kind: 'TEXT', options: {} })
    expect(['f1', 'f2', 'f3']).not.toContain(next[3].id)
    expect(fields).toHaveLength(3)
  })

  it('renames a field and keeps its id and kind', async () => {
    const wrapper = make()
    await nameInput(wrapper, 0).setValue('開始日期')
    expect(emitted(wrapper)[0][0]).toEqual({ ...fields[0], name: '開始日期' })
    expect(fields[0].name).toBe('日期')
  })

  it('changing kind keeps the id and resets options to the new kind defaults', async () => {
    const wrapper = make()
    await wrapper.findAll('select.subfields__kind')[1].setValue('NUMBER')
    expect(emitted(wrapper)[0][1]).toEqual({
      id: 'f2',
      name: '狀態',
      kind: 'NUMBER',
      options: { integer: false, min: null, max: null, unit: null },
    })
  })

  it('changing to SELECT resets choices to empty', async () => {
    const wrapper = make()
    await wrapper.findAll('select.subfields__kind')[0].setValue('SELECT')
    expect(emitted(wrapper)[0][0]).toEqual({ id: 'f1', name: '日期', kind: 'SELECT', options: { choices: [] } })
  })

  it('moves fields up and down, disabling the ends', async () => {
    const wrapper = make()
    expect(wrapper.find('[aria-label="上移 Move up"]').attributes('disabled')).toBeDefined()
    await wrapper.findAll('[aria-label="下移 Move down"]')[0].trigger('click')
    expect(emitted(wrapper)[0].map((f) => f.id)).toEqual(['f2', 'f1', 'f3'])
  })

  it('removes a field by its name', async () => {
    const wrapper = make()
    await wrapper.find('[aria-label="移除欄位 狀態 Remove field 狀態"]').trigger('click')
    expect(emitted(wrapper)[0].map((f) => f.id)).toEqual(['f1', 'f3'])
  })

  it('edits nested SELECT choices and keeps the choice ids', async () => {
    const wrapper = make()
    await wrapper.find('[aria-label="選項 1 名稱 Choice 1"]').setValue('死亡')
    expect(emitted(wrapper)[0][1]).toEqual({
      id: 'f2',
      name: '狀態',
      kind: 'SELECT',
      options: { choices: [{ id: 'c1', label: '死亡' }] },
    })
  })

  it('edits a nested RELATION target', async () => {
    const wrapper = make()
    await wrapper.find('select:not(.subfields__kind)').setValue('t1')
    expect(emitted(wrapper)[0][2]).toEqual({
      id: 'f3',
      name: '物品',
      kind: 'RELATION',
      options: { targetTypeId: 't1', multiple: false },
    })
  })

  it('flags empty and duplicate names inline and still emits', async () => {
    const wrapper = make([
      { id: 'a', name: '名稱', kind: 'TEXT', options: {} },
      { id: 'b', name: ' 名稱 ', kind: 'TEXT', options: {} },
      { id: 'c', name: ' ', kind: 'TEXT', options: {} },
    ])
    expect(nameInput(wrapper, 0).attributes('aria-invalid')).toBe('true')
    expect(nameInput(wrapper, 1).attributes('aria-invalid')).toBe('true')
    expect(wrapper.text()).toContain('欄位名稱重複')
    expect(wrapper.text()).toContain('請輸入欄位名稱')
    await nameInput(wrapper, 2).setValue('新欄位')
    expect(emitted(wrapper)).toHaveLength(1)
  })

  it('emits nothing when disabled', async () => {
    const wrapper = make(fields, true)
    await wrapper.find('.subfields > [data-ui="chip-button"]').trigger('click')
    await nameInput(wrapper, 0).setValue('x')
    await wrapper.findAll('select.subfields__kind')[1].setValue('NUMBER')
    expect(wrapper.emitted('update:fields')).toBeUndefined()
  })
})

describe('SubFieldsEditor language', () => {
  afterEach(() => {
    localStorage.setItem('novelink.primaryLanguage', 'zh-Hant')
    localStorage.setItem('novelink.secondaryLanguage', 'en')
  })

  it('shows English only when primary is English and secondary is off', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    const wrapper = mount(SubFieldsEditor, {
      props: { fields, label: 'Columns', typeChoices },
      global: { plugins: [pinia] },
    })
    expect(wrapper.find('[role="group"]').attributes('aria-label')).toBe('Columns')
    expect(wrapper.find('[aria-label="Move up"]').exists()).toBe(true)
    expect(wrapper.find('.subfields > [data-ui="chip-button"]').text()).toBe('Add field')
  })
})
