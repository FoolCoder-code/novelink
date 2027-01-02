import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import YearField from './YearField.vue'
import { useToastStore } from '@/stores/toast'

beforeEach(() => setActivePinia(createPinia()))

const source = readFileSync(join(process.cwd(), 'src/components/datepicker/YearField.vue'), 'utf8')
const styles = source.slice(source.indexOf('<style scoped>'), source.indexOf('</style>'))

function mountYear(modelValue: number | null = 417, flags: { disabled?: boolean; locked?: boolean } = {}) {
  return mount(YearField, { props: { modelValue, ...flags } })
}

const input = (w: ReturnType<typeof mountYear>) => w.get('input')
const jump = (w: ReturnType<typeof mountYear>, text: string) =>
  w.findAll('button').find((b) => b.text() === text)!

describe('YearField', () => {
  it('puts the year box first, then a grid with plus on top and minus below', () => {
    const w = mountYear()
    const grid = w.get('.yf__steps')
    expect(input(w).element.nextElementSibling).toBe(grid.element)
    expect(grid.findAll('button').map((b) => b.text())).toEqual(['+1', '+10', '+100', '+1000', '-1', '-10', '-100', '-1000'])
    expect(input(w).element.value).toBe('417')
  })

  it('keeps each minus under its plus in the same column', () => {
    const texts = mountYear().findAll('.yf__steps button').map((b) => b.text())
    expect(texts.slice(0, 4).map((t) => t.slice(1))).toEqual(texts.slice(4).map((t) => t.slice(1)))
  })

  it('never wraps the grid', () => {
    expect(styles).not.toMatch(/text-wrap/)
    expect(styles).not.toMatch(/\.yf__steps \{[^}]*flex-wrap/)
    expect(styles).toMatch(/\.yf__steps \{[^}]*grid-template-columns: repeat\(4,/)
  })

  it('moves the whole grid under the year box when both do not fit on one line', () => {
    expect(styles).toMatch(/\.yf__row \{[^}]*flex-wrap: wrap/)
    expect(styles).toMatch(/\.yf__steps \{[^}]*flex: 1 1 auto/)
  })

  it('lets the row shrink inside the panel with no fixed total width', () => {
    expect(styles).not.toMatch(/\.yf(__row|__steps|__step)? \{[^}]*(^|[;\s{])width: \d+px/)
    expect(styles).toMatch(/\.yf__row \{[^}]*width: 100%/)
    expect(styles).toMatch(/\.yf__steps \{[^}]*min-width: 0/)
    expect(styles).toMatch(/\.yf__steps \{[^}]*repeat\(4, minmax\(0, 1fr\)\)/)
    expect(styles).toMatch(/\.yf__num \{[^}]*min-width: 0/)
  })

  it('names each jump button by its amount', () => {
    const w = mountYear()
    const labels = w.findAll('.yf__steps button').map((b) => b.attributes('aria-label'))
    expect(labels.slice(0, 2)).toEqual(['加 1 年 Add 1 year', '加 10 年 Add 10 years'])
    expect(labels.slice(4)).toEqual(['減 1 年 Subtract 1 year', '減 10 年 Subtract 10 years', '減 100 年 Subtract 100 years', '減 1000 年 Subtract 1000 years'])
  })

  it('captions the year and names the group and the input by the caption', () => {
    const w = mountYear()
    const caption = w.get('.yf__caption')
    expect(caption.text()).toBe('年份 Year')
    expect(w.attributes('role')).toBe('group')
    expect(w.attributes('aria-labelledby')).toBe(caption.attributes('id'))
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

  it('takes the width of its panel as one column', () => {
    expect(styles).toMatch(/\.yf \{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
  })
})
