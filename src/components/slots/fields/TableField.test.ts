import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { SubField, TableOptions } from '@/db/slots'
import TableField from './TableField.vue'

vi.mock('../index', async () => {
  const { defineComponent, h } = await import('vue')
  const textInput = defineComponent({
    props: ['modelValue', 'options', 'inputId', 'disabled', 'lookup'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          id: props.inputId,
          value: (props.modelValue as string | null) ?? '',
          disabled: props.disabled,
          onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value),
        })
    },
  })
  const numberInput = defineComponent({
    props: ['modelValue', 'options', 'inputId', 'disabled', 'lookup'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          id: props.inputId,
          type: 'number',
          value: (props.modelValue as number | null) ?? '',
          disabled: props.disabled,
          onInput: (e: Event) => emit('update:modelValue', Number((e.target as HTMLInputElement).value)),
        })
    },
  })
  return { FIELD_COMPONENTS: { TEXT: textInput, NUMBER: numberInput } }
})

vi.mock('@/components/db/ViewBar.vue', async () => {
  const { defineComponent, h } = await import('vue')
  type Opt = { value: string; label: string }
  const stub = defineComponent({
    props: ['groupOptions', 'sortOptions', 'viewOptions', 'group', 'sort', 'view'],
    emits: ['update:group', 'update:sort', 'update:view'],
    setup(props, { emit }) {
      const buttons = (list: Opt[] | undefined, kind: string, event: 'update:sort' | 'update:group' | 'update:view') =>
        (list ?? []).map((o) =>
          h('button', { type: 'button', 'data-testid': `${kind}-${o.value}`, onClick: () => emit(event, o.value) }, o.label),
        )
      return () =>
        h('div', { class: 'viewbar-stub' }, [
          ...buttons(props.sortOptions as Opt[], 'sort', 'update:sort'),
          ...buttons(props.groupOptions as Opt[], 'group', 'update:group'),
          ...buttons(props.viewOptions as Opt[], 'view', 'update:view'),
        ])
    },
  })
  return { default: stub }
})

const text = (id: string, name: string): SubField => ({ id, name, kind: 'TEXT', options: {} })
const num = (id: string, name: string): SubField => ({
  id,
  name,
  kind: 'NUMBER',
  options: { integer: false, min: null, max: null, unit: null },
})

const columns: SubField[] = [text('name', '名稱'), num('qty', '數量')]
const options = { columns, defaultView: 'table' } as TableOptions

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

function mountField(
  modelValue: Record<string, unknown>[] = [],
  extra: Partial<{ disabled: boolean; invalid: boolean; options: TableOptions }> = {},
) {
  return mount(TableField, {
    props: {
      modelValue: deepFreeze(modelValue),
      options: extra.options ?? options,
      inputId: 'table-1',
      disabled: extra.disabled,
      invalid: extra.invalid,
    },
  })
}

const sample = () => [
  { name: 'rope', qty: 1 },
  { name: 'lamp', qty: 2 },
]

describe('TableField table view', () => {
  it('renders headers with kind badges as column headers', () => {
    const wrapper = mountField(sample())
    const headers = wrapper.findAll('thead th')
    expect(headers[0].attributes('scope')).toBe('col')
    expect(headers[0].text()).toContain('名稱')
    expect(headers[0].text()).toContain('TEXT')
    expect(headers[1].text()).toContain('NUM')
  })

  it('renders rows with editable cells', () => {
    const wrapper = mountField(sample())
    expect(wrapper.findAll('tbody tr')).toHaveLength(2)
    const inputs = wrapper.findAll('tbody input')
    expect(inputs).toHaveLength(4)
    expect((inputs[0].element as HTMLInputElement).value).toBe('rope')
    expect((inputs[3].element as HTMLInputElement).value).toBe('2')
  })

  it('defaults to the table view', () => {
    const wrapper = mountField(sample())
    expect(wrapper.find('table').exists()).toBe(true)
  })

  it('adds a row built from column defaults', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('.table-field__add').trigger('click')
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([...sample(), { name: '', qty: null }])
  })

  it('removes a row by its aria-label', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('button[aria-label="移除第 1 列"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([{ name: 'lamp', qty: 2 }])
  })

  it('edits a cell, emits a new array and keeps the prop untouched', async () => {
    const list = sample()
    const wrapper = mountField(list)
    await wrapper.findAll('tbody input')[2].setValue('torch')
    const emitted = wrapper.emitted('update:modelValue')![0][0] as Record<string, unknown>[]
    expect(emitted).toEqual([
      { name: 'rope', qty: 1 },
      { name: 'torch', qty: 2 },
    ])
    expect(emitted).not.toBe(wrapper.props('modelValue'))
    expect(list[1].name).toBe('lamp')
  })

  it('preserves unknown keys and ignores orphan cell keys', async () => {
    const wrapper = mountField([{ name: 'rope', qty: 1, legacy: 'keep', gone: 'x' }])
    expect(wrapper.findAll('tbody input')).toHaveLength(2)
    await wrapper.findAll('tbody input')[0].setValue('lamp')
    const [row] = wrapper.emitted('update:modelValue')![0][0] as Record<string, unknown>[]
    expect(row).toEqual({ name: 'lamp', qty: 1, legacy: 'keep', gone: 'x' })
  })

  it('shows a disabled hint when no columns are set', () => {
    const wrapper = mountField([], { options: { columns: [], defaultView: 'table' } })
    const hint = wrapper.get('button#table-1')
    expect(hint.attributes('disabled')).toBeDefined()
    expect(hint.text()).toContain('尚未設定欄位')
    expect(wrapper.find('table').exists()).toBe(false)
  })

  it('honors disabled on add, remove and cells', () => {
    const wrapper = mountField(sample(), { disabled: true })
    expect(wrapper.get('.table-field__add').attributes('disabled')).toBeDefined()
    expect(wrapper.get('button[aria-label="移除第 1 列"]').attributes('disabled')).toBeDefined()
    for (const input of wrapper.findAll('tbody input')) expect(input.attributes('disabled')).toBeDefined()
  })

  it('wires inputId to the add button and sets aria-invalid', () => {
    const wrapper = mountField(sample(), { invalid: true })
    expect(wrapper.get('.table-field__add').attributes('id')).toBe('table-1')
    expect(wrapper.attributes('aria-invalid')).toBe('true')
  })

  it('gives every icon-only button an aria-label', () => {
    const wrapper = mountField(sample())
    for (const button of wrapper.findAll('button')) {
      if (button.text() === '') expect(button.attributes('aria-label')).toBeTruthy()
    }
  })
})
