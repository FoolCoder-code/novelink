import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FieldProps } from '../types'
import LongTextField from './LongTextField.vue'

vi.mock('@/api/mention', () => ({ resolveMention: vi.fn(), resolveMentionIds: vi.fn().mockResolvedValue([]) }))
vi.mock('@/api/timeline', () => ({ listDerivedAliases: vi.fn().mockResolvedValue([]) }))

beforeEach(() => setActivePinia(createPinia()))

function mountField(props: Partial<FieldProps> = {}) {
  return mount(LongTextField, { props: { modelValue: '', options: {}, inputId: 'l-1', ...props } })
}

describe('LongTextField', () => {
  it('renders a textarea with at least three rows', () => {
    const wrapper = mountField({ modelValue: '第一行\n第二行' })
    const area = wrapper.find('textarea')
    expect(area.classes()).toContain('nl-input')
    expect(Number(area.attributes('rows'))).toBeGreaterThanOrEqual(3)
    expect(area.element.value).toBe('第一行\n第二行')
  })

  it('emits the typed string at once, and nothing more when editing ends', async () => {
    const wrapper = mountField()
    const area = wrapper.find('textarea')
    await area.trigger('focus')
    await flushPromises()
    await area.setValue('段落')
    expect(wrapper.emitted('update:modelValue')).toEqual([['段落']])
    await area.trigger('blur')
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')).toEqual([['段落']])
  })

  it('grows to the content height on input', async () => {
    const wrapper = mountField({ modelValue: 'a' })
    const area = wrapper.find('textarea')
    Object.defineProperty(area.element, 'scrollHeight', { configurable: true, value: 120 })
    await area.trigger('focus')
    await flushPromises()
    await area.setValue('a\nb\nc\nd\ne')
    expect(area.element.style.height).toBe('120px')
  })

  it('uses inputId, readonly when disabled, and aria-invalid when invalid', () => {
    const area = mountField({ disabled: true, invalid: true }).find('textarea')
    expect(area.attributes('id')).toBe('l-1')
    expect(area.element.readOnly).toBe(true)
    expect(area.attributes('aria-disabled')).toBe('true')
    expect(area.attributes('aria-invalid')).toBe('true')
  })

  it('applies ariaLabel as aria-label only when provided', () => {
    expect(mountField({ ariaLabel: '摘要 Summary' }).find('textarea').attributes('aria-label')).toBe('摘要 Summary')
    expect(mountField().find('textarea').attributes('aria-label')).toBeUndefined()
  })

  it('shows mention chips below the text when disabled', async () => {
    const { resolveMentionIds } = await import('@/api/mention')
    vi.mocked(resolveMentionIds).mockResolvedValueOnce([
      { status: 'ok', displayText: '林默', handle: 'hero', name: '林默', typeId: 't', entryId: 'e1', literal: null, slot: null },
    ])
    const wrapper = mountField({ modelValue: '見 \uE000e:e1\uE001', disabled: true })
    await vi.waitFor(() => expect(wrapper.find('.mt-chip__name').text()).toBe('林默'))
  })

  it('shows no mention chips for an editable field', async () => {
    const { resolveMentionIds } = await import('@/api/mention')
    vi.mocked(resolveMentionIds).mockImplementation(async (refs) =>
      refs.map(() => ({ status: 'ok', displayText: '林默', handle: 'hero', name: '林默', typeId: 't', entryId: 'e1', literal: null, slot: null })),
    )
    const wrapper = mountField({ modelValue: '見 \uE000e:e1\uE001' })
    await vi.waitFor(() => expect(wrapper.find('.mt-token').text()).toBe('林默'), { timeout: 3000 })
    expect(wrapper.find('.mt-chips').exists()).toBe(false)
    vi.mocked(resolveMentionIds).mockResolvedValue([])
  })
})
