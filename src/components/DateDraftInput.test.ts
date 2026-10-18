import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import DateDraftInput from './DateDraftInput.vue'
import type { DateDraft } from '@/timeline/draft'
import source from './DateDraftInput.vue?raw'

beforeEach(() => setActivePinia(createPinia()))

const empty: DateDraft = { year: null, month: null, day: null, hour: null }

function mountInput(modelValue: DateDraft = { ...empty }, flags: { disabled?: boolean; invalid?: boolean } = {}) {
  return mount(DateDraftInput, { props: { modelValue, name: '開始 Start', ...flags } })
}

function stepper(wrapper: ReturnType<typeof mountInput>, dir: '增加' | '減少', part: string) {
  return wrapper.findAll('button.tef__step').find((b) => {
    const text = b.attributes('aria-label') ?? ''
    return text.includes(dir) && text.includes(part)
  })!
}

function partInput(wrapper: ReturnType<typeof mountInput>, part: string) {
  return wrapper.get(`input[aria-label="開始 Start ${part}"]`)
}

describe('DateDraftInput', () => {
  it('renders one side as a root row of four parts with a stepper pair each', () => {
    const wrapper = mountInput()
    expect(wrapper.classes()).toContain('tef__side')
    expect(wrapper.findAll('.tef__part')).toHaveLength(4)
    expect(wrapper.findAll('input.tef__num')).toHaveLength(4)
    expect(wrapper.findAll('button.tef__step')).toHaveLength(8)
  })

  it('names each part with the side name and the part name', () => {
    const wrapper = mountInput()
    expect(wrapper.findAll('input.tef__num').map((i) => i.attributes('aria-label'))).toEqual([
      '開始 Start 年 Year',
      '開始 Start 月 Month',
      '開始 Start 日 Day',
      '開始 Start 時 Hour',
    ])
  })

  it('emits a new draft with the typed part and the rest kept', async () => {
    const wrapper = mountInput({ ...empty, year: 417 })
    await partInput(wrapper, '月 Month').setValue('3')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ year: 417, month: 3, day: null, hour: null }])
  })

  it('emits null for an emptied part', async () => {
    const wrapper = mountInput({ ...empty, year: 417, month: 3 })
    await partInput(wrapper, '月 Month').setValue('')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ year: 417, month: null, day: null, hour: null }])
  })

  it('steps a part from its fallback when empty and clamps it to its bounds', async () => {
    const wrapper = mountInput({ ...empty, year: 417, month: 12 })
    await stepper(wrapper, '增加', '月').trigger('click')
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({ month: 12 })
    await stepper(wrapper, '增加', '日').trigger('click')
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({ day: 1 })
  })

  it('steps with ArrowUp and ArrowDown on a part', async () => {
    const wrapper = mountInput({ ...empty, year: 417, hour: 5 })
    await partInput(wrapper, '時 Hour').trigger('keydown', { key: 'ArrowUp' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({ hour: 6 })
    await partInput(wrapper, '時 Hour').trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({ hour: 4 })
  })

  it('takes the steppers out of the tab order', () => {
    const wrapper = mountInput()
    for (const step of wrapper.findAll('button.tef__step')) expect(step.attributes('tabindex')).toBe('-1')
  })

  it('disables every part and stepper when disabled', () => {
    const wrapper = mountInput({ ...empty }, { disabled: true })
    for (const el of [...wrapper.findAll('input'), ...wrapper.findAll('button')]) {
      expect(el.attributes('disabled')).toBeDefined()
    }
  })

  it('marks every part aria-invalid when invalid', () => {
    const wrapper = mountInput({ ...empty }, { invalid: true })
    for (const input of wrapper.findAll('input.tef__num')) expect(input.attributes('aria-invalid')).toBe('true')
  })

  it('hides the browser spinner arrows in its number inputs', () => {
    expect(source).toMatch(/appearance:\s*textfield/)
    expect(source).toMatch(/::-webkit-inner-spin-button/)
  })
})
