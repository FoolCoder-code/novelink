import { createPinia, setActivePinia } from 'pinia'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Choice } from '@/db/slots'
import MultiSelectField from './MultiSelectField.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

const choices: Choice[] = [
  { id: 'c1', label: '沉默' },
  { id: 'c2', label: '謹慎' },
  { id: 'c3', label: '左撇子' },
]

type Wrapper = VueWrapper<InstanceType<typeof MultiSelectField>>
const mounted: Wrapper[] = []

function mountField(
  modelValue: string[] = [],
  flags: { disabled?: boolean; invalid?: boolean; choices?: Choice[]; ariaLabel?: string } = {},
): Wrapper {
  const wrapper = mount(MultiSelectField, {
    attachTo: document.body,
    props: {
      modelValue,
      options: { choices: flags.choices ?? choices },
      inputId: 'traits',
      disabled: flags.disabled,
      invalid: flags.invalid,
      ariaLabel: flags.ariaLabel,
    },
  })
  mounted.push(wrapper)
  return wrapper
}

function emitted(wrapper: Wrapper) {
  return wrapper.emitted('update:modelValue') ?? []
}

function trigger(wrapper: Wrapper) {
  return wrapper.get('#traits')
}

function options(wrapper: Wrapper) {
  return wrapper.findAll('[role="option"]')
}

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
})

describe('MultiSelectField', () => {
  it('renders selected choices as pills in value order', () => {
    const wrapper = mountField(['c2', 'c1'])
    expect(wrapper.findAll('[data-ui="tag"]').map((pill) => pill.text())).toEqual(['謹慎', '沉默'])
  })

  it('shows deleted choices as a removable pill', async () => {
    const wrapper = mountField(['c1', 'gone'])
    const pills = wrapper.findAll('[data-ui="tag"]')
    expect(pills[1].text()).toBe('（已刪除） (Deleted)')
    await wrapper.get('button[aria-label="移除 Remove （已刪除） (Deleted)"]').trigger('click')
    expect(emitted(wrapper)).toEqual([[['c1']]])
  })

  it('removes a choice from its pill button', async () => {
    const wrapper = mountField(['c1', 'c2'])
    await wrapper.get('button[aria-label="移除 Remove 沉默"]').trigger('click')
    expect(emitted(wrapper)).toEqual([[['c2']]])
  })

  it('renders each id once', () => {
    const wrapper = mountField(['c1', 'c1'])
    expect(wrapper.findAll('[data-ui="tag"]')).toHaveLength(1)
  })

  it('wires the add button to the input id and exposes popup state', () => {
    const wrapper = mountField()
    const button = trigger(wrapper)
    expect(button.element.tagName).toBe('BUTTON')
    expect(button.attributes('aria-haspopup')).toBe('listbox')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(button.text()).toBe('+ 選擇 Select')
  })

  it('opens a listbox of unselected choices and selects with Enter', async () => {
    const wrapper = mountField(['c2'])
    await trigger(wrapper).trigger('click')
    const listbox = wrapper.get('[role="listbox"]')
    expect(options(wrapper).map((option) => option.text())).toEqual(['沉默', '左撇子'])
    expect(trigger(wrapper).attributes('aria-expanded')).toBe('true')

    await listbox.trigger('keydown', { key: 'ArrowDown' })
    await listbox.trigger('keydown', { key: 'Enter' })
    expect(emitted(wrapper)).toEqual([[['c2', 'c3']]])
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('moves the active option with arrow keys and wraps', async () => {
    const wrapper = mountField()
    await trigger(wrapper).trigger('click')
    const listbox = wrapper.get('[role="listbox"]')
    expect(options(wrapper)[0].attributes('aria-selected')).toBe('true')

    await listbox.trigger('keydown', { key: 'ArrowUp' })
    expect(options(wrapper)[2].attributes('aria-selected')).toBe('true')
    await listbox.trigger('keydown', { key: 'ArrowDown' })
    expect(options(wrapper)[0].attributes('aria-selected')).toBe('true')
  })

  it('opens from the keyboard with ArrowDown on the trigger', async () => {
    const wrapper = mountField()
    await trigger(wrapper).trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
  })

  it('closes on Escape and returns focus to the trigger', async () => {
    const wrapper = mountField()
    await trigger(wrapper).trigger('click')
    await wrapper.get('[role="listbox"]').trigger('keydown', { key: 'Escape' })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger(wrapper).element)
  })

  it('selects a choice on click', async () => {
    const wrapper = mountField()
    await trigger(wrapper).trigger('click')
    await options(wrapper)[1].trigger('click')
    expect(emitted(wrapper)).toEqual([[['c2']]])
  })

  it('closes when clicking outside', async () => {
    const wrapper = mountField()
    await trigger(wrapper).trigger('click')
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('shows a hint and does not open when there are no choices', async () => {
    const wrapper = mountField([], { choices: [] })
    expect(wrapper.text()).toContain('尚無選項')
    expect(trigger(wrapper).attributes('aria-disabled')).toBe('true')
    await trigger(wrapper).trigger('click')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('does not open when every choice is already selected', async () => {
    const wrapper = mountField(['c1', 'c2', 'c3'])
    expect(trigger(wrapper).attributes('aria-disabled')).toBe('true')
    await trigger(wrapper).trigger('click')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('hides remove buttons and blocks opening when disabled', async () => {
    const wrapper = mountField(['c1'], { disabled: true })
    expect(wrapper.find('[data-ui="tag-remove"]').exists()).toBe(false)
    expect(trigger(wrapper).attributes('disabled')).toBeUndefined()
    expect(trigger(wrapper).attributes('aria-disabled')).toBe('true')
    await trigger(wrapper).trigger('click')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('marks the trigger invalid', () => {
    const wrapper = mountField([], { invalid: true })
    expect(trigger(wrapper).attributes('aria-invalid')).toBe('true')
  })

  it('applies ariaLabel to the trigger and the listbox only when provided', async () => {
    const named = mountField([], { ariaLabel: '陣營 Camp' })
    expect(trigger(named).attributes('aria-label')).toBe('陣營 Camp 新增 Add')
    await trigger(named).trigger('click')
    expect(named.get('[role="listbox"]').attributes('aria-label')).toBe('陣營 Camp')

    const plain = mountField()
    expect(trigger(plain).attributes('aria-label')).toBeUndefined()
    await trigger(plain).trigger('click')
    expect(plain.get('[role="listbox"]').attributes('aria-label')).toBeUndefined()
  })
})
