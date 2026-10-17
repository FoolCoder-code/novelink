import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SubField, TableOptions } from '@/db/slots'
import TableField from './TableField.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

vi.mock('../index', async () => {
  const { defineComponent, h } = await import('vue')
  const textInput = defineComponent({
    props: ['modelValue', 'options', 'inputId', 'disabled', 'lookup', 'ariaLabel'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          id: props.inputId,
          'aria-label': props.ariaLabel,
          value: (props.modelValue as string | null) ?? '',
          disabled: props.disabled,
          onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value),
        })
    },
  })
  const numberInput = defineComponent({
    props: ['modelValue', 'options', 'inputId', 'disabled', 'lookup', 'ariaLabel'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          id: props.inputId,
          'aria-label': props.ariaLabel,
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
    await wrapper.get('button[aria-label="移除第 1 列 Remove row 1"]').trigger('click')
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
    expect(wrapper.get('button[aria-label="移除第 1 列 Remove row 1"]').attributes('disabled')).toBeDefined()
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

describe('TableField list, card, sort, group and reorder', () => {
  const nameValues = (wrapper: ReturnType<typeof mountField>) =>
    wrapper.findAll('input[id$="-name"]').map((input) => (input.element as HTMLInputElement).value)

  it('renders each row as a stacked block in the list view', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('[data-testid="view-list"]').trigger('click')
    expect(wrapper.find('table').exists()).toBe(false)
    expect(wrapper.findAll('.table-field__block')).toHaveLength(2)
    expect(wrapper.findAll('.table-field__block label')[0].text()).toBe('名稱')
  })

  it('renders each row as a bordered card in the cards view', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('[data-testid="view-cards"]').trigger('click')
    expect(wrapper.findAll('.table-field__card')).toHaveLength(2)
  })

  it('starts in the defaultView', () => {
    const wrapper = mountField(sample(), { options: { columns, defaultView: 'cards' } })
    expect(wrapper.find('table').exists()).toBe(false)
    expect(wrapper.findAll('.table-field__card')).toHaveLength(2)
  })

  it('removes a row from the list view', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('[data-testid="view-list"]').trigger('click')
    await wrapper.get('button[aria-label="移除第 2 列 Remove row 2"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([{ name: 'rope', qty: 1 }])
  })

  it('moves a row down in manual order from the table', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('button[aria-label="下移 Move down"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([
      { name: 'lamp', qty: 2 },
      { name: 'rope', qty: 1 },
    ])
  })

  it('moves a row up in manual order from the cards view', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('[data-testid="view-cards"]').trigger('click')
    await wrapper.findAll('button[aria-label="上移 Move up"]')[1].trigger('click')
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([
      { name: 'lamp', qty: 2 },
      { name: 'rope', qty: 1 },
    ])
  })

  it('hides move buttons under a display-only sort and keeps stored order on edit', async () => {
    const wrapper = mountField([
      { name: 'lamp', qty: 2 },
      { name: 'rope', qty: 1 },
    ])
    await wrapper.get('[data-testid="sort-f:qty"]').trigger('click')
    expect(wrapper.find('button[aria-label="上移 Move up"]').exists()).toBe(false)
    expect(wrapper.findAll('tbody input[id$="-qty"]').map((i) => (i.element as HTMLInputElement).value)).toEqual([
      '1',
      '2',
    ])

    await wrapper.findAll('input[id$="-name"]')[0].setValue('torch')
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([
      { name: 'lamp', qty: 2 },
      { name: 'torch', qty: 1 },
    ])
  })

  it('edits the stored row when a sorted list view is edited', async () => {
    const wrapper = mountField([
      { name: 'rope', qty: 1 },
      { name: 'lamp', qty: 2 },
    ])
    await wrapper.get('[data-testid="view-list"]').trigger('click')
    await wrapper.get('[data-testid="sort-f:name"]').trigger('click')
    expect(nameValues(wrapper)).toEqual(['lamp', 'rope'])
    await wrapper.findAll('input[id$="-qty"]')[0].setValue(9)
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([
      { name: 'rope', qty: 1 },
      { name: 'lamp', qty: 9 },
    ])
  })

  it('renders group heading rows in the table with an empty placeholder', async () => {
    const wrapper = mountField([
      { name: 'x', qty: 1 },
      { name: '', qty: 2 },
      { name: 'x', qty: 3 },
    ])
    await wrapper.get('[data-testid="group-f:name"]').trigger('click')
    const heads = wrapper.findAll('.table-field__group-row th').map((th) => th.text())
    expect(heads).toEqual(['x', '（空） (Empty)'])
  })

  it('renders group headings in the list view', async () => {
    const wrapper = mountField([
      { name: 'x', qty: 1 },
      { name: 'y', qty: 2 },
    ])
    await wrapper.get('[data-testid="view-cards"]').trigger('click')
    await wrapper.get('[data-testid="group-f:name"]').trigger('click')
    const heads = wrapper.findAll('.table-field__group-head').map((head) => head.text())
    expect(heads).toEqual(['x', 'y'])
  })

  it('sorts numbers numerically and puts empty values last', async () => {
    const wrapper = mountField([
      { name: 'c', qty: null },
      { name: 'a', qty: 10 },
      { name: 'b', qty: 9 },
    ])
    await wrapper.get('[data-testid="view-list"]').trigger('click')
    await wrapper.get('[data-testid="sort-f:qty"]').trigger('click')
    expect(nameValues(wrapper)).toEqual(['b', 'a', 'c'])
  })
})

describe('TableField cell labels', () => {
  it('names each cell by its column and stored row position', () => {
    const wrapper = mountField(sample())
    expect(wrapper.findAll('tbody input').map((input) => input.attributes('aria-label'))).toEqual([
      '名稱（第 1 列） (Row 1)',
      '數量（第 1 列） (Row 1)',
      '名稱（第 2 列） (Row 2)',
      '數量（第 2 列） (Row 2)',
    ])
  })

  it('keeps the stored row position after a display-only sort, in every view', async () => {
    const wrapper = mountField([
      { name: 'lamp', qty: 2 },
      { name: 'rope', qty: 1 },
    ])
    await wrapper.get('[data-testid="sort-f:qty"]').trigger('click')
    const names = () => wrapper.findAll('input[id$="-name"]').map((input) => input.attributes('aria-label'))
    expect(names()).toEqual(['名稱（第 2 列） (Row 2)', '名稱（第 1 列） (Row 1)'])
    await wrapper.get('[data-testid="view-list"]').trigger('click')
    expect(names()).toEqual(['名稱（第 2 列） (Row 2)', '名稱（第 1 列） (Row 1)'])
  })
})

describe('TableField width', () => {
  const sfc = readFileSync(resolve(process.cwd(), 'src/components/slots/fields/TableField.vue'), 'utf8')
  const rule = (selector: string) => {
    const start = sfc.indexOf(`\n${selector} {`)
    return start < 0 ? '' : sfc.slice(start, sfc.indexOf('}', start))
  }

  it('spans the full width of its section and lets the ViewBar wrap', () => {
    const root = rule('.table-field')
    expect(root).toMatch(/width:\s*100%/)
    expect(root).toMatch(/min-width:\s*0/)
    expect(root).toMatch(/flex-wrap:\s*nowrap/)
    expect(sfc).toMatch(/\.table-field :deep\(\.nl-vb\)\s*\{[^}]*flex-wrap:\s*wrap[^}]*max-width:\s*100%/)
  })
})
