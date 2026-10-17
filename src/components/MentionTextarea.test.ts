import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listDerivedAliases } from '@/api/timeline'
import { resolveMention, resolveMentions } from '@/api/mention'
import type { RelationLookup } from './slots/types'
import MentionTextarea from './MentionTextarea.vue'

vi.mock('@/api/mention', () => ({ resolveMention: vi.fn(), resolveMentions: vi.fn() }))
vi.mock('@/api/timeline', () => ({ listDerivedAliases: vi.fn() }))

const hero = { id: 'e1', name: 'Hero', typeId: 't', handle: 'hero' }
const ann = { id: 'e2', name: 'Ann', typeId: 't', handle: 'ann' }

function lookup(): RelationLookup {
  return { names: {}, search: vi.fn().mockResolvedValue([hero, ann]) }
}

/** Feeds each update back as the prop, as the parent's v-model does. */
function mountArea(props: Record<string, unknown> = {}) {
  const wrapper = mount(MentionTextarea, {
    props: {
      modelValue: '',
      inputId: 'm-1',
      lookup: lookup(),
      ...props,
      'onUpdate:modelValue': (value: string) => wrapper.setProps({ modelValue: value }),
    },
  })
  return wrapper
}

/** Types into the textarea the way the browser reports it, with the caret at the end. */
async function type(wrapper: ReturnType<typeof mountArea>, value: string, isComposing = false) {
  const area = wrapper.find('textarea')
  await area.trigger('focus')
  area.element.value = value
  area.element.setSelectionRange(value.length, value.length)
  await area.trigger('input', { isComposing })
  await flushPromises()
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(resolveMention).mockReset()
  vi.mocked(resolveMentions).mockReset().mockResolvedValue([])
  vi.mocked(listDerivedAliases).mockReset().mockResolvedValue([])
})

const heroResolved = { status: 'resolved', entryId: 'e1', display: 'Hero', kind: { type: 'name' } } as const

/** Mounts with the raw text, waits out the resolve debounce and returns the wrapper. */
async function mountResolved(modelValue: string, results: unknown[]) {
  vi.mocked(resolveMentions).mockResolvedValue(results as never)
  const wrapper = mountArea({ modelValue })
  await vi.waitFor(() => expect(wrapper.find('.mt-token').classes()).not.toContain('is-pending'), { timeout: 3000 })
  return wrapper
}

describe('MentionTextarea rendered view', () => {
  it('shows the resolved display value while unfocused and keeps the raw text in title', async () => {
    const wrapper = await mountResolved('見 @hero', [heroResolved])
    const token = wrapper.find('.mt-token.is-resolved')
    expect(token.text()).toBe('Hero')
    expect(token.attributes('title')).toBe('@hero')
    expect(wrapper.find('.mt-mirror').text()).toBe('見 Hero')
    expect(wrapper.find('.mt-field').classes()).toContain('is-rendered')
  })

  it('shows the raw mention text while focused and returns to the rendered view on blur', async () => {
    const wrapper = await mountResolved('見 @hero', [heroResolved])
    const area = wrapper.find('textarea')
    await area.trigger('focus')
    expect(wrapper.find('.mt-token.is-resolved').text()).toBe('@hero')
    expect(wrapper.find('.mt-field').classes()).not.toContain('is-rendered')
    await area.trigger('blur')
    expect(wrapper.find('.mt-token.is-resolved').text()).toBe('Hero')
    expect(wrapper.find('.mt-field').classes()).toContain('is-rendered')
  })

  it('keeps unresolved mentions raw with the broken style', async () => {
    const wrapper = await mountResolved('見 @hero 與 @nobody', [
      heroResolved,
      { status: 'unresolved', reason: { code: 'unknownHandle' } },
    ])
    expect(wrapper.find('.mt-token.is-broken').text()).toBe('@nobody')
    expect(wrapper.find('.mt-token.is-broken').attributes('title')).toBe('@nobody')
    expect(wrapper.find('.mt-mirror').text()).toBe('見 Hero 與 @nobody')
  })

  it('keeps the stored value raw and emits nothing on focus or blur', async () => {
    const wrapper = await mountResolved('見 @hero', [heroResolved])
    const area = wrapper.find('textarea')
    await area.trigger('focus')
    await area.trigger('blur')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(area.element.value).toBe('見 @hero')
  })

  it('switches to the raw text and places the caret at the end of a clicked token', async () => {
    const wrapper = await mountResolved('見 @hero 後', [heroResolved])
    const token = wrapper.find('.mt-token.is-resolved')
    await token.trigger('mousedown')
    const area = wrapper.find('textarea').element
    expect(wrapper.find('.mt-field').classes()).not.toContain('is-rendered')
    expect(area.selectionStart).toBe('見 @hero'.length)
    expect(area.selectionEnd).toBe('見 @hero'.length)
  })

  it('places the caret at the end when the click lands outside the text', async () => {
    const wrapper = await mountResolved('見 @hero', [heroResolved])
    await wrapper.find('.mt-mirror').trigger('mousedown')
    expect(wrapper.find('textarea').element.selectionStart).toBe('見 @hero'.length)
  })

  it('closes the picker on blur', async () => {
    const wrapper = mountArea()
    await type(wrapper, '@h')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
    await wrapper.find('textarea').trigger('blur')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })
})

describe('MentionTextarea highlight', () => {
  it('styles resolved and broken mentions in the raw text and leaves the rest plain', async () => {
    const wrapper = await mountResolved('見 @hero 與 @nobody', [
      heroResolved,
      { status: 'unresolved', reason: { code: 'unknownHandle' } },
    ])
    await wrapper.find('textarea').trigger('focus')
    expect(wrapper.find('.mt-token.is-resolved').text()).toBe('@hero')
    expect(wrapper.find('.mt-token.is-broken').text()).toBe('@nobody')
    expect(wrapper.find('.mt-mirror').text()).toBe('見 @hero 與 @nobody')
  })

  it('requests resolution for the distinct raw mentions after the debounce', async () => {
    vi.useFakeTimers()
    vi.mocked(resolveMentions).mockResolvedValue([heroResolved, { status: 'unresolved', reason: { code: 'unknownHandle' } }])
    mountArea({ modelValue: '見 @hero 與 @nobody' })
    await vi.advanceTimersByTimeAsync(250)
    expect(resolveMentions).toHaveBeenCalledWith(['@hero', '@nobody'])
    vi.useRealTimers()
  })

  it('keeps the mirror one line taller when the text ends with a newline', () => {
    const wrapper = mountArea({ modelValue: '第一行\n' })
    expect(wrapper.find('.mt-mirror').element.textContent?.endsWith('\n ')).toBe(true)
  })

  it('marks the field readonly when disabled', () => {
    const area = mountArea({ disabled: true }).find('textarea')
    expect(area.element.readOnly).toBe(true)
    expect(area.attributes('aria-disabled')).toBe('true')
  })
})

describe('MentionTextarea autocomplete', () => {
  it('opens the entry list after @ and inserts the chosen handle', async () => {
    const wrapper = mountArea()
    await type(wrapper, '見 @')
    const options = wrapper.findAll('[role="option"]')
    expect(options.map((o) => o.text())).toEqual(['Hero@hero', 'Ann@ann'])
    expect(wrapper.find('textarea').attributes('aria-expanded')).toBe('true')
    const area = wrapper.find('textarea')
    await area.trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.find('[role="option"].is-active').text()).toContain('Ann')
    await area.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['見 @ann'])
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('inserts with Tab and closes on Escape', async () => {
    const wrapper = mountArea()
    await type(wrapper, '@')
    await wrapper.find('textarea').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    await type(wrapper, '@h')
    await wrapper.find('textarea').trigger('keydown', { key: 'Tab' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['@hero'])
  })

  it('lists the derived alias keys after the handle and a colon', async () => {
    vi.mocked(resolveMention).mockResolvedValue({ status: 'resolved', entryId: 'e1', display: 'Hero', kind: { type: 'name' } })
    vi.mocked(listDerivedAliases).mockResolvedValue([
      { key: 'k', relationId: 'r', side: 'target', otherEntryId: 'e2', otherHandle: 'ann', head: '徒弟', values: [{ id: 'v', text: '甲', sort: 0 }] },
    ])
    const wrapper = mountArea()
    await type(wrapper, '@hero:')
    expect(resolveMention).toHaveBeenCalledWith('@hero')
    expect(listDerivedAliases).toHaveBeenCalledWith('e1')
    expect(wrapper.find('[role="option"]').text()).toContain('徒弟:ann')
    await wrapper.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['@hero:徒弟:ann'])
  })

  it('does not open the list while IME composition is active', async () => {
    const wrapper = mountArea()
    await wrapper.find('textarea').trigger('compositionstart')
    await type(wrapper, '@', true)
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(resolveMention).not.toHaveBeenCalled()
    await wrapper.find('textarea').trigger('compositionend')
    await type(wrapper, '@h')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true)
  })

  it('does not handle Enter while composing', async () => {
    const wrapper = mountArea()
    await type(wrapper, '@')
    await wrapper.find('textarea').trigger('keydown', { key: 'Enter', isComposing: true })
    expect(wrapper.emitted('update:modelValue')?.some((e) => e[0] === '@hero')).toBe(false)
  })
})
