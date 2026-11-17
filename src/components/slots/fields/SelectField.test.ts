import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SelectOptions } from '@/db/slots'
import { useLanguageStore } from '@/stores/language'
import type { FieldProps } from '../types'
import SelectField from './SelectField.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  const language = useLanguageStore()
  language.setPrimary('zh-Hant')
  language.setSecondary('en')
})

const options: SelectOptions = {
  choices: [
    { id: 'a', label: '甲' },
    { id: 'b', label: '乙' },
  ],
}

function mountField(props: Partial<FieldProps> = {}) {
  return mount(SelectField, { props: { modelValue: null, options, inputId: 's-1', ...props } })
}

describe('SelectField', () => {
  it('shows only the English label when primary is English and secondary is off', () => {
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    const texts = mountField({ modelValue: 'gone' }).findAll('option').map((option) => option.text())
    expect(texts).toContain('(Deleted option)')
  })

  it('renders an empty option followed by the choices', () => {
    const select = mountField().find('select')
    const texts = select.findAll('option').map((option) => option.text())
    expect(texts).toEqual(['—', '甲', '乙'])
    expect(select.attributes('data-ui')).toBe('select')
  })

  it('selects the stored choice id', () => {
    expect(mountField({ modelValue: 'b' }).find('select').element.value).toBe('b')
  })

  it('emits the chosen id', async () => {
    const wrapper = mountField()
    await wrapper.find('select').setValue('a')
    expect(wrapper.emitted('update:modelValue')).toEqual([['a']])
  })

  it('emits null when the empty option is chosen', async () => {
    const wrapper = mountField({ modelValue: 'a' })
    await wrapper.find('select').setValue('')
    expect(wrapper.emitted('update:modelValue')).toEqual([[null]])
  })

  it('shows a disabled option for a deleted choice instead of dropping it', () => {
    const select = mountField({ modelValue: 'gone' }).find('select')
    const deleted = select.findAll('option').find((option) => option.text() === '（已刪除的選項） (Deleted option)')
    expect(deleted).toBeDefined()
    expect(deleted?.attributes('disabled')).toBeDefined()
    expect(select.element.value).toBe('gone')
  })

  it('shows no deleted option for a valid or empty value', () => {
    expect(mountField({ modelValue: 'a' }).text()).not.toContain('已刪除的選項')
    expect(mountField({ modelValue: null }).text()).not.toContain('已刪除的選項')
  })

  it('ignores changes and keeps the value when disabled', async () => {
    const wrapper = mountField({ modelValue: 'a', disabled: true })
    const select = wrapper.find('select')
    expect(select.attributes('aria-disabled')).toBe('true')
    await select.setValue('b')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(select.element.value).toBe('a')
  })

  it('uses inputId and sets aria-invalid when invalid', () => {
    const select = mountField({ invalid: true }).find('select')
    expect(select.attributes('id')).toBe('s-1')
    expect(select.attributes('aria-invalid')).toBe('true')
  })

  it('applies ariaLabel as aria-label only when provided', () => {
    expect(mountField({ ariaLabel: '陣營 Camp' }).find('select').attributes('aria-label')).toBe('陣營 Camp')
    expect(mountField().find('select').attributes('aria-label')).toBeUndefined()
  })
})
