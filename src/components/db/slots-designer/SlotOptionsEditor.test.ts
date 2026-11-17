import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it } from 'vitest'
import type { SlotKind } from '@/api/world'
import type { Options, SubField } from '@/db/slots'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import SlotOptionsEditor from './SlotOptionsEditor.vue'

function make(kind: string, options: Options, extra: Record<string, unknown> = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(SlotOptionsEditor, {
    props: { kind: kind as SlotKind, options, ...extra },
    global: { plugins: [pinia] },
  })
}

function input(wrapper: ReturnType<typeof make>, label: string) {
  const el = wrapper.findAll('label').find((l) => l.text() === label)
  if (!el) throw new Error(`no label ${label}`)
  return wrapper.find(`#${el.attributes('for')}`)
}

describe('SlotOptionsEditor NUMBER', () => {
  const base = { integer: false, min: null, max: null, unit: null }

  it('renders from options', () => {
    const wrapper = make('NUMBER', { ...base, min: 1, max: 9, unit: '歲' })
    expect(input(wrapper, '最小值 Min').element).toHaveProperty('value', '1')
    expect(input(wrapper, '最大值 Max').element).toHaveProperty('value', '9')
    expect(input(wrapper, '單位 Unit').element).toHaveProperty('value', '歲')
    expect((wrapper.find('[role="switch"]').element as HTMLInputElement).checked).toBe(false)
  })

  it('toggles integer by emitting a new object and keeps the prop untouched', async () => {
    const options = { ...base }
    const wrapper = make('NUMBER', options)
    await wrapper.find('[role="switch"]').setValue(true)
    const [[next]] = wrapper.emitted('update:options') as [Options][]
    expect(next).toEqual({ ...base, integer: true })
    expect(next).not.toBe(options)
    expect(options.integer).toBe(false)
  })

  it('emits min and max as numbers and empty text as null', async () => {
    const wrapper = make('NUMBER', { ...base, min: 2, max: 5 })
    await input(wrapper, '最小值 Min').setValue('3.5')
    await input(wrapper, '最大值 Max').setValue('  ')
    expect(wrapper.emitted('update:options')).toEqual([
      [{ ...base, min: 3.5, max: 5 }],
      [{ ...base, min: 2, max: null }],
    ])
  })

  it('rejects invalid text inline without emitting', async () => {
    const wrapper = make('NUMBER', { ...base })
    const min = input(wrapper, '最小值 Min')
    await min.setValue('abc')
    expect(wrapper.emitted('update:options')).toBeUndefined()
    expect(min.attributes('aria-invalid')).toBe('true')
    const described = min.attributes('aria-describedby') as string
    expect(wrapper.find(`#${described}`).text()).toBe('請輸入有效數字 Enter a valid number')
    expect(min.element).toHaveProperty('value', 'abc')
  })

  it('flags min greater than max but still emits', async () => {
    const wrapper = make('NUMBER', { ...base, max: 3 })
    const min = input(wrapper, '最小值 Min')
    await min.setValue('10')
    expect(wrapper.emitted('update:options')).toEqual([[{ ...base, min: 10, max: 3 }]])
    expect(min.attributes('aria-invalid')).toBe('true')
    expect(wrapper.text()).toContain('最小值不可大於最大值')
  })

  it('emits a trimmed unit and null for blank unit', async () => {
    const wrapper = make('NUMBER', { ...base, unit: 'kg' })
    const unit = input(wrapper, '單位 Unit')
    await unit.setValue('  公斤  ')
    await unit.setValue('   ')
    expect(wrapper.emitted('update:options')).toEqual([
      [{ ...base, unit: '公斤' }],
      [{ ...base, unit: null }],
    ])
  })

  it('keeps invalid draft text when the integer switch changes', async () => {
    const wrapper = make('NUMBER', { ...base })
    await input(wrapper, '最小值 Min').setValue('x')
    await wrapper.setProps({ options: { ...base, integer: true } })
    expect(input(wrapper, '最小值 Min').element).toHaveProperty('value', 'x')
  })

  it('emits nothing when disabled', async () => {
    const wrapper = make('NUMBER', { ...base }, { disabled: true })
    await wrapper.find('[role="switch"]').trigger('click')
    await input(wrapper, '單位 Unit').setValue('kg')
    expect(wrapper.emitted('update:options')).toBeUndefined()
    expect(input(wrapper, '單位 Unit').attributes('disabled')).toBeDefined()
  })

  it('gives every input an accessible name', () => {
    const wrapper = make('NUMBER', { ...base })
    const controls = wrapper.findAll('input:not([role="switch"])')
    expect(controls).toHaveLength(3)
    controls.forEach((el) => {
      expect(wrapper.find(`label[for="${el.attributes('id')}"]`).exists()).toBe(true)
    })
    expect(wrapper.find('[role="switch"]').attributes('aria-labelledby')).toBeTruthy()
  })
})

describe('SlotOptionsEditor IMAGE', () => {
  it('binds the count segment to multiple', async () => {
    const wrapper = make('IMAGE', { multiple: false })
    const radios = () => wrapper.findAll('[role="radio"]')
    expect(radios().map((r) => r.attributes('aria-checked'))).toEqual(['true', 'false'])
    await radios()[1].trigger('click')
    expect(wrapper.emitted('update:options')).toEqual([[{ multiple: true }]])
  })

  it('reflects multiple in the checked segment', () => {
    const wrapper = make('IMAGE', { multiple: true })
    expect(wrapper.findAll('[role="radio"]').map((r) => r.attributes('aria-checked'))).toEqual(['false', 'true'])
  })
})

describe('SlotOptionsEditor kinds without options', () => {
  it.each(['TEXT', 'LONG_TEXT', 'TAGS'])('shows the no-option note for %s', (kind) => {
    const wrapper = make(kind, {})
    expect(wrapper.text()).toContain('此類型沒有額外設定 No extra options')
    expect(wrapper.find('input').exists()).toBe(false)
  })
})

describe('SlotOptionsEditor SELECT, MULTI_SELECT and RELATION', () => {
  const choices = [
    { id: 'a', label: '存活' },
    { id: 'b', label: '死亡' },
  ]

  it.each(['SELECT', 'MULTI_SELECT'])('renders %s choices and emits a new choices object', async (kind) => {
    const options = { choices }
    const wrapper = make(kind, options)
    expect(wrapper.findAll('input').map((i) => i.element.value)).toEqual(['存活', '死亡'])
    await wrapper.find('[data-ui="chip-button"]').trigger('click')
    expect(wrapper.emitted('update:options')).toBeUndefined()
    await wrapper.findAll('input')[2].setValue('丙')
    const [[next]] = wrapper.emitted('update:options') as [Options][]
    expect(next).toEqual({ choices: [...choices, { id: expect.any(String), label: '丙' }] })
    expect(options.choices).toHaveLength(2)
  })

  it('passes relation type choices through and emits the new target', async () => {
    const typeChoices = [{ id: 't1', name: '角色 Character' }]
    const wrapper = make('RELATION', { targetTypeId: null, multiple: false }, { typeChoices })
    expect(wrapper.findAll('option').map((o) => o.text())).toEqual(['—（請選擇） — (select)', '角色 Character'])
    await wrapper.find('select').setValue('t1')
    expect(wrapper.emitted('update:options')).toEqual([[{ targetTypeId: 't1', multiple: false }]])
  })

  it('emits nothing from the choices editor when disabled', async () => {
    const wrapper = make('SELECT', { choices }, { disabled: true })
    await wrapper.find('[data-ui="chip-button"]').trigger('click')
    expect(wrapper.emitted('update:options')).toBeUndefined()
  })

  it.each(['SELECT', 'MULTI_SELECT'])('does not save a blank or duplicate %s name', async (kind) => {
    const wrapper = make(kind, { choices })
    const toast = useToastStore()
    await wrapper.findAll('input')[0].setValue('  ')
    expect(wrapper.emitted('update:options')).toBeUndefined()
    expect(wrapper.findAll('input')[0].attributes('aria-invalid')).toBe('true')
    expect(toast.current?.kind).toBe('error')

    await wrapper.findAll('input')[0].setValue('死亡')
    expect(wrapper.emitted('update:options')).toBeUndefined()
    expect(wrapper.findAll('input')[1].attributes('aria-invalid')).toBe('true')
    expect(toast.current?.text).toBe('選項名稱不可重複 Option names must be unique')
  })

  it('saves a valid rename through the options update', async () => {
    const wrapper = make('SELECT', { choices })
    await wrapper.findAll('input')[1].setValue('亡故')
    expect(wrapper.emitted('update:options')).toEqual([
      [{ choices: [choices[0], { id: 'b', label: '亡故' }] }],
    ])
  })
})

describe('SlotOptionsEditor LIST and TABLE', () => {
  const itemFields: SubField[] = [
    { id: 'd', name: '日期', kind: 'DATE', options: { rulesetId: 'gregorian' } },
    { id: 't', name: '文字', kind: 'TEXT', options: {} },
  ]

  it('LIST edits itemFields and keeps other shape intact', async () => {
    const options = { itemFields }
    const wrapper = make('LIST', options)
    expect(wrapper.findAll('select.subfields__kind')).toHaveLength(2)
    await wrapper.find('[data-ui="chip-button"]').trigger('click')
    const [[next]] = wrapper.emitted('update:options') as [Options][]
    expect(next).toEqual({ itemFields: [...itemFields, { id: expect.any(String), name: '', kind: 'TEXT', options: {} }] })
    expect(options.itemFields).toHaveLength(2)
  })

  it('TABLE edits columns and keeps defaultView', async () => {
    const wrapper = make('TABLE', { columns: itemFields, defaultView: 'list' })
    await wrapper.find('[aria-label="移除欄位 文字 Remove field 文字"]').trigger('click')
    expect(wrapper.emitted('update:options')).toEqual([[{ columns: [itemFields[0]], defaultView: 'list' }]])
  })

  it('TABLE binds defaultView to the segmented control', async () => {
    const wrapper = make('TABLE', { columns: [], defaultView: 'table' })
    const radios = () => wrapper.findAll('[role="radio"]')
    expect(radios().map((r) => r.attributes('aria-checked'))).toEqual(['true', 'false', 'false'])
    await radios()[2].trigger('click')
    expect(wrapper.emitted('update:options')).toEqual([[{ columns: [], defaultView: 'cards' }]])
  })

  it('TABLE and LIST emit nothing when disabled', async () => {
    const table = make('TABLE', { columns: itemFields, defaultView: 'table' }, { disabled: true })
    await table.find('[data-ui="chip-button"]').trigger('click')
    await table.findAll('[role="radio"]')[1].trigger('click')
    expect(table.emitted('update:options')).toBeUndefined()
    const list = make('LIST', { itemFields }, { disabled: true })
    await list.find('[data-ui="chip-button"]').trigger('click')
    expect(list.emitted('update:options')).toBeUndefined()
  })
})

describe('SlotOptionsEditor language', () => {
  afterEach(() => {
    localStorage.setItem('novelink.primaryLanguage', 'zh-Hant')
    localStorage.setItem('novelink.secondaryLanguage', 'en')
  })

  it('shows English only when primary is English and secondary is off', () => {
    localStorage.setItem('novelink.primaryLanguage', 'en')
    localStorage.setItem('novelink.secondaryLanguage', 'off')
    const wrapper = make('TABLE', { columns: [], defaultView: 'table' })
    expect(wrapper.text()).toContain('Default view')
    expect(wrapper.text()).not.toContain('預設檢視')
    expect(wrapper.find('[role="radiogroup"]').attributes('aria-label')).toBe('Default view')
  })
})

describe('SlotOptionsEditor DATE', () => {
  it('shows the calendar select and forwards its change', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    useCalendarStore().rulesets = [
      { yearHours: 0, offsetHours: 0, id: 'gregorian', name: '公曆 Gregorian', origin: 'builtin', hoursPerDay: 24, minutesPerHour: 60, leap: 'gregorian', months: [] },
    ]
    const wrapper = mount(SlotOptionsEditor, {
      props: { kind: 'DATE' as SlotKind, options: { rulesetId: 'gregorian' } },
      global: { plugins: [pinia] },
    })
    expect(wrapper.text()).toContain('曆法 Calendar')
    expect(wrapper.text()).not.toContain('No extra options')
    await wrapper.find('select').setValue('gregorian')
    expect(wrapper.emitted('update:options')).toEqual([[{ rulesetId: 'gregorian' }]])
  })
})
