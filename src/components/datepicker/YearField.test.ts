import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import YearField from './YearField.vue'
import { useToastStore } from '@/stores/toast'

beforeEach(() => setActivePinia(createPinia()))

function mountYear(modelValue: number | null = 417, flags: { disabled?: boolean; locked?: boolean } = {}) {
  return mount(YearField, { props: { modelValue, ...flags } })
}

const input = (w: ReturnType<typeof mountYear>) => w.get('input')
const jump = (w: ReturnType<typeof mountYear>, text: string) =>
  w.findAll('button').find((b) => b.text() === text)!

describe('YearField', () => {
  it('shows the four back jumps, the year, then the four forward jumps', () => {
    const w = mountYear()
    expect(w.findAll('button').map((b) => b.text())).toEqual(['-1000', '-100', '-10', '-1', '+1', '+10', '+100', '+1000'])
    expect(input(w).element.value).toBe('417')
  })

  it('captions the year and names the input by the caption', () => {
    const w = mountYear()
    const caption = w.get('.yf__caption')
    expect(caption.text()).toBe('年份 Year')
    expect(w.get('input').attributes('aria-labelledby')).toBe(caption.attributes('id'))
  })

  it('shows 0 dimmed when the value is empty', () => {
    const w = mountYear(null)
    expect(input(w).element.value).toBe('0')
    expect(input(w).classes()).toContain('is-dim')
  })

  it('jumps by the button amount, from an empty value as 0', async () => {
    const w = mountYear(5)
    await jump(w, '+10').trigger('click')
    await jump(w, '-1000').trigger('click')
    expect(w.emitted('update:modelValue')).toEqual([[15], [-995]])
    const empty = mountYear(null)
    await jump(empty, '+1').trigger('click')
    expect(empty.emitted('update:modelValue')).toEqual([[1]])
  })

  it('clamps a jump to the year range', async () => {
    const w = mountYear(99995)
    await jump(w, '+1000').trigger('click')
    expect(w.emitted('update:modelValue')).toEqual([[99999]])
  })

  it('allows negative years', async () => {
    const w = mountYear(0)
    await jump(w, '-100').trigger('click')
    expect(w.emitted('update:modelValue')).toEqual([[-100]])
  })

  it('commits a typed year on Enter', async () => {
    const w = mountYear(417)
    await input(w).setValue('-42')
    expect(w.emitted('update:modelValue')).toBeUndefined()
    await input(w).trigger('keydown', { key: 'Enter' })
    expect(w.emitted('update:modelValue')).toEqual([[-42]])
  })

  it('commits a typed year on blur', async () => {
    const w = mountYear(417)
    await input(w).setValue('500')
    await input(w).trigger('blur')
    expect(w.emitted('update:modelValue')).toEqual([[500]])
  })

  it('reverts a typed year on Escape', async () => {
    const w = mountYear(417)
    await input(w).setValue('999')
    await input(w).trigger('keydown', { key: 'Escape' })
    expect(input(w).element.value).toBe('417')
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('marks non-year text invalid, then reverts it with one status message', async () => {
    const w = mountYear(417)
    await input(w).setValue('1e3')
    expect(input(w).attributes('aria-invalid')).toBe('true')
    await input(w).trigger('keydown', { key: 'Enter' })
    expect(w.emitted('update:modelValue')).toBeUndefined()
    expect(input(w).element.value).toBe('417')
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('ignores the buttons and typing when disabled or locked', async () => {
    for (const flags of [{ disabled: true }, { locked: true }]) {
      const w = mountYear(1, flags)
      expect(input(w).attributes('disabled')).toBeDefined()
      expect(jump(w, '+1').attributes('disabled')).toBeDefined()
      await jump(w, '+1').trigger('click')
      expect(w.emitted('update:modelValue')).toBeUndefined()
    }
  })

  it('takes the jump buttons out of the tab order', () => {
    const w = mountYear()
    for (const button of w.findAll('button')) expect(button.attributes('tabindex')).toBe('-1')
  })

  it('takes an input id from the caller so a label can point at it', () => {
    const w = mount(YearField, { props: { modelValue: 417, inputId: 'when' } })
    expect(w.get('input').attributes('id')).toBe('when')
  })

  it('marks the input invalid when the caller says so', () => {
    const w = mount(YearField, { props: { modelValue: 417, invalid: true } })
    expect(input(w).attributes('aria-invalid')).toBe('true')
  })
})
