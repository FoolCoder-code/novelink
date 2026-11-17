import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import TagsField from './TagsField.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

function mountTags(
  modelValue: string[] = [],
  flags: { disabled?: boolean; invalid?: boolean; ariaLabel?: string } = {},
) {
  return mount(TagsField, { props: { modelValue, options: {}, inputId: 'tags-1', ...flags } })
}

function emitted(wrapper: ReturnType<typeof mountTags>) {
  return wrapper.emitted('update:modelValue') ?? []
}

describe('TagsField', () => {
  it('renders pills with a leading hash', () => {
    const wrapper = mountTags(['主角', '信差'])
    expect(wrapper.findAll('[data-ui="tag"]').map((pill) => pill.text())).toEqual(['#主角', '#信差'])
  })

  it('keeps a long tag inside its own pill in the box', () => {
    const long = 'x'.repeat(120)
    const wrapper = mountTags([long])
    const pill = wrapper.get('[data-ui="field-box"] [data-ui="tag"]')
    expect(pill.text()).toBe(`#${long}`)
    expect(wrapper.get('input').classes()).toContain('nl-tags__input')
  })

  it('wires the input id', () => {
    const wrapper = mountTags()
    expect(wrapper.get('input').attributes('id')).toBe('tags-1')
    expect(wrapper.get('input').attributes('placeholder')).toBe('+ 標籤 + Tag')
  })

  it('adds a stripped and trimmed tag on Enter', async () => {
    const wrapper = mountTags(['主角'])
    await wrapper.get('input').setValue('  #信差 ')
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    expect(emitted(wrapper)).toEqual([[['主角', '信差']]])
  })

  it('adds a tag on comma and full-width comma', async () => {
    const wrapper = mountTags()
    await wrapper.get('input').setValue('甲，')
    expect(emitted(wrapper)).toEqual([[['甲']]])
    await wrapper.get('input').setValue('乙,')
    expect(emitted(wrapper)[1]).toEqual([['乙']])
  })

  it('appends new tags in order and ignores empty and duplicate input', async () => {
    const wrapper = mountTags(['b', 'a'])
    await wrapper.get('input').setValue('c')
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    expect(emitted(wrapper)).toEqual([[['b', 'a', 'c']]])

    await wrapper.get('input').setValue('#  ')
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    await wrapper.get('input').setValue('a')
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    expect(emitted(wrapper)).toHaveLength(1)
  })

  it('does not commit while composing', async () => {
    const wrapper = mountTags()
    await wrapper.get('input').setValue('注音')
    await wrapper.get('input').trigger('keydown', { key: 'Enter', isComposing: true })
    expect(emitted(wrapper)).toHaveLength(0)
  })

  it('removes the last tag on Backspace only when the input is empty', async () => {
    const wrapper = mountTags(['主角', '信差'])
    await wrapper.get('input').setValue('x')
    await wrapper.get('input').trigger('keydown', { key: 'Backspace' })
    expect(emitted(wrapper)).toHaveLength(0)

    await wrapper.get('input').setValue('')
    await wrapper.get('input').trigger('keydown', { key: 'Backspace' })
    expect(emitted(wrapper)).toEqual([[['主角']]])
  })

  it('removes a tag from its pill button', async () => {
    const wrapper = mountTags(['主角', '信差'])
    await wrapper.get('button[aria-label="移除 Remove #信差"]').trigger('click')
    expect(emitted(wrapper)).toEqual([[['主角']]])
  })

  it('hides remove buttons and blocks editing when disabled', async () => {
    const wrapper = mountTags(['主角'], { disabled: true })
    expect(wrapper.find('button').exists()).toBe(false)
    const input = wrapper.get('input')
    expect(input.attributes('readonly')).toBeDefined()
    expect(input.attributes('disabled')).toBeUndefined()
    await input.setValue('新增')
    await input.trigger('keydown', { key: 'Enter' })
    expect(emitted(wrapper)).toHaveLength(0)
  })

  it('marks the input invalid', () => {
    const wrapper = mountTags([], { invalid: true })
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
  })

  it('applies ariaLabel to the input only when provided', () => {
    expect(mountTags([], { ariaLabel: '標籤 Tags' }).get('input').attributes('aria-label')).toBe('標籤 Tags')
    expect(mountTags().get('input').attributes('aria-label')).toBeUndefined()
  })
})
