import { createPinia, setActivePinia } from 'pinia'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListOptions, SubField } from '@/db/slots'
import ListField from './ListField.vue'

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

const fields: SubField[] = [text('text', '文字'), num('n', '數量')]
const options = { itemFields: fields } as ListOptions

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

function rowsOf(list: Record<string, unknown>[]) {
  return deepFreeze(list)
}

function mountField(
  modelValue: Record<string, unknown>[] = [],
  extra: Partial<{ disabled: boolean; invalid: boolean; options: ListOptions }> = {},
) {
  return mount(ListField, {
    props: {
      modelValue: rowsOf(modelValue),
      options: extra.options ?? options,
      inputId: 'list-1',
      disabled: extra.disabled,
      invalid: extra.invalid,
    },
  })
}

const sample = () => [
  { text: 'alpha', n: 1 },
  { text: 'beta', n: 2 },
]

describe('ListField basics', () => {
  it('renders one item per row with cells', () => {
    const wrapper = mountField(sample())
    expect(wrapper.findAll('.list-field__item')).toHaveLength(2)
    const inputs = wrapper.findAll('input')
    expect(inputs).toHaveLength(4)
    expect((inputs[0].element as HTMLInputElement).value).toBe('alpha')
    expect((inputs[3].element as HTMLInputElement).value).toBe('2')
    expect(wrapper.find('.list-field__index').text()).toBe('01')
  })

  it('adds an item built from field defaults', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('.nl-pill__add').trigger('click')
    const emitted = wrapper.emitted('update:modelValue')!
    expect(emitted[0][0]).toEqual([...sample(), { text: '', n: null }])
  })

  it('removes an item by its aria-label', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('button[aria-label="移除第 1 項 Remove item 1"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([{ text: 'beta', n: 2 }])
  })

  it('edits a cell and emits a new array without mutating the prop', async () => {
    const list = sample()
    const wrapper = mountField(list)
    const input = wrapper.findAll('input')[2]
    await input.setValue('gamma')
    const emitted = wrapper.emitted('update:modelValue')![0][0] as Record<string, unknown>[]
    expect(emitted).toEqual([
      { text: 'alpha', n: 1 },
      { text: 'gamma', n: 2 },
    ])
    expect(emitted).not.toBe(wrapper.props('modelValue'))
    expect(list[1].text).toBe('beta')
  })

  it('preserves unknown keys and ignores orphan cell keys', async () => {
    const wrapper = mountField([{ text: 'alpha', n: 1, legacy: 'keep', gone: 'x' }])
    expect(wrapper.findAll('input')).toHaveLength(2)
    await wrapper.findAll('input')[0].setValue('beta')
    const [row] = wrapper.emitted('update:modelValue')![0][0] as Record<string, unknown>[]
    expect(row).toEqual({ text: 'beta', n: 1, legacy: 'keep', gone: 'x' })
  })

  it('shows a disabled hint when no fields are set', () => {
    const wrapper = mountField([], { options: { itemFields: [] } })
    const hint = wrapper.get('button#list-1')
    expect(hint.attributes('disabled')).toBeDefined()
    expect(hint.text()).toContain('尚未設定欄位')
  })

  it('honors disabled on add, remove and cells', () => {
    const wrapper = mountField(sample(), { disabled: true })
    expect(wrapper.get('.nl-pill__add').attributes('disabled')).toBeDefined()
    expect(wrapper.get('button[aria-label="移除第 1 項 Remove item 1"]').attributes('disabled')).toBeDefined()
    for (const input of wrapper.findAll('input')) expect(input.attributes('disabled')).toBeDefined()
  })

  it('wires inputId to the add button and sets aria-invalid', () => {
    const wrapper = mountField(sample(), { invalid: true })
    expect(wrapper.get('.nl-pill__add').attributes('id')).toBe('list-1')
    expect(wrapper.attributes('aria-invalid')).toBe('true')
  })

  it('gives every icon-only button an aria-label', () => {
    const wrapper = mountField(sample())
    for (const button of wrapper.findAll('button')) {
      if (button.text() === '') expect(button.attributes('aria-label')).toBeTruthy()
    }
  })

  it('shows the field name as a label in the fields view', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('[data-testid="view-fields"]').trigger('click')
    expect(wrapper.find('.list-field__cells--fields').exists()).toBe(true)
  })
})

describe('ListField sort, group and reorder', () => {
  const textValues = (wrapper: ReturnType<typeof mountField>) =>
    wrapper.findAll('input[id$="-text"]').map((input) => (input.element as HTMLInputElement).value)

  it('moves an item down in manual order and emits the new order', async () => {
    const wrapper = mountField(sample())
    await wrapper.get('button[aria-label="下移 Move down"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([
      { text: 'beta', n: 2 },
      { text: 'alpha', n: 1 },
    ])
  })

  it('disables move up on the first item and move down on the last', () => {
    const wrapper = mountField(sample())
    expect(wrapper.get('button[aria-label="上移 Move up"]').attributes('disabled')).toBeDefined()
    expect(wrapper.findAll('button[aria-label="下移 Move down"]')[1].attributes('disabled')).toBeDefined()
  })

  it('hides move buttons under a display-only sort and keeps stored order on edit', async () => {
    const wrapper = mountField([
      { text: 'beta', n: 2 },
      { text: 'alpha', n: 1 },
    ])
    await wrapper.get('[data-testid="sort-f:text"]').trigger('click')
    expect(wrapper.find('button[aria-label="上移 Move up"]').exists()).toBe(false)
    expect(textValues(wrapper)).toEqual(['alpha', 'beta'])

    await wrapper.findAll('input[id$="-text"]')[0].setValue('zeta')
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([
      { text: 'beta', n: 2 },
      { text: 'zeta', n: 1 },
    ])
  })

  it('sorts numbers numerically and puts empty values last', async () => {
    const wrapper = mountField([
      { text: 'c', n: null },
      { text: 'a', n: 10 },
      { text: 'b', n: 9 },
    ])
    await wrapper.get('[data-testid="sort-f:n"]').trigger('click')
    expect(textValues(wrapper)).toEqual(['b', 'a', 'c'])
  })

  it('offers only text fields for grouping', () => {
    const wrapper = mountField(sample())
    expect(wrapper.find('[data-testid="group-f:text"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="group-f:n"]').exists()).toBe(false)
  })

  it('renders group headings with an empty placeholder', async () => {
    const wrapper = mountField([
      { text: 'x', n: 1 },
      { text: '', n: 2 },
      { text: 'x', n: 3 },
    ])
    await wrapper.get('[data-testid="group-f:text"]').trigger('click')
    const heads = wrapper.findAll('.list-field__group-head').map((head) => head.text())
    expect(heads).toEqual(['x', '（空） (Empty)'])
    expect(wrapper.findAll('.list-field__group')[0].findAll('.list-field__item')).toHaveLength(2)
  })

  it('edits a grouped row through its stored index', async () => {
    const wrapper = mountField([
      { text: 'b', n: 1 },
      { text: 'a', n: 2 },
    ])
    await wrapper.get('[data-testid="sort-f:text"]').trigger('click')
    await wrapper.findAll('input[id$="-n"]')[0].setValue(7)
    expect(wrapper.emitted('update:modelValue')![0][0]).toEqual([
      { text: 'b', n: 1 },
      { text: 'a', n: 7 },
    ])
  })
})

describe('ListField cell labels', () => {
  it('names each cell by its field and stored item position', () => {
    const wrapper = mountField(sample())
    expect(wrapper.findAll('input').map((input) => input.attributes('aria-label'))).toEqual([
      '文字（第 1 項） (Item 1)',
      '數量（第 1 項） (Item 1)',
      '文字（第 2 項） (Item 2)',
      '數量（第 2 項） (Item 2)',
    ])
  })

  it('keeps the stored position after a display-only sort', async () => {
    const wrapper = mountField([
      { text: 'beta', n: 2 },
      { text: 'alpha', n: 1 },
    ])
    await wrapper.get('[data-testid="sort-f:text"]').trigger('click')
    expect(wrapper.findAll('input[id$="-text"]').map((input) => input.attributes('aria-label'))).toEqual([
      '文字（第 2 項） (Item 2)',
      '文字（第 1 項） (Item 1)',
    ])
  })
})

describe('ListField width', () => {
  const sfc = readFileSync(resolve(process.cwd(), 'src/components/slots/fields/ListField.vue'), 'utf8')
  const rule = (selector: string) => {
    const start = sfc.indexOf(`\n${selector} {`)
    return start < 0 ? '' : sfc.slice(start, sfc.indexOf('}', start))
  }

  it('spans the full width of its section and keeps children from forcing it wider', () => {
    const root = rule('.list-field')
    expect(root).toMatch(/width:\s*100%/)
    expect(root).toMatch(/min-width:\s*0/)
    expect(root).toMatch(/flex-wrap:\s*nowrap/)
  })

  it('lets flex children shrink instead of overflowing the row', () => {
    expect(rule('.list-field__item')).toMatch(/min-width:\s*0/)
    expect(rule('.list-field__cells')).toMatch(/min-width:\s*0/)
    expect(rule('.list-field__cell')).toMatch(/min-width:\s*0/)
    expect(rule('.list-field__cell')).toMatch(/max-width:\s*100%/)
  })

  it('gives each field of the fields view a readable width before it wraps to its own line', () => {
    expect(rule('.list-field__cells--fields .list-field__cell')).toMatch(/flex:\s*1 1 \d+em/)
  })

  it('lets the ViewBar row wrap inside the section', () => {
    expect(sfc).toMatch(/\.list-field :deep\(\.nl-vb\)\s*\{[^}]*flex-wrap:\s*wrap[^}]*max-width:\s*100%/)
  })

  it('sets no fixed width or min-width on cells, so long content wraps', () => {
    for (const selector of ['.list-field__item', '.list-field__cells', '.list-field__cell']) {
      expect(rule(selector)).not.toMatch(/(^|[\s;])(min-)?width:\s*\d+px/)
    }
    expect(sfc).not.toMatch(/text-wrap/)
  })
})
