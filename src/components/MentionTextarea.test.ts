import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listDerivedAliases } from '@/api/timeline'
import { resolveMention, resolveMentionIds } from '@/api/mention'
import type { RelationLookup } from './slots/types'
import MentionTextarea from './MentionTextarea.vue'

vi.mock('@/api/mention', () => ({ resolveMention: vi.fn(), resolveMentionIds: vi.fn() }))
vi.mock('@/api/timeline', () => ({ listDerivedAliases: vi.fn() }))

const O = ''
const C = ''
const T = (body: string) => `${O}${body}${C}`
/** Test setup shows the secondary language, so placeholders and labels are bilingual. */
const PENDING = '〔解析中〕 〔Resolving〕'
const GONE_ENTRY = '〔已刪除條目〕 〔Entry removed〕'
const mounted: { unmount: () => void }[] = []

const hero = { id: 'e1', name: '林默', typeId: 't', handle: 'hero' }
const ann = { id: 'e2', name: '沈舟', typeId: 't', handle: 'ann' }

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
  mounted.push(wrapper)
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

/** Replaces the textarea value with the caret at `caret`, as a browser edit would. */
async function edit(wrapper: ReturnType<typeof mountArea>, value: string, caret: number) {
  const area = wrapper.find('textarea')
  area.element.value = value
  area.element.setSelectionRange(caret, caret)
  await area.trigger('input')
  await flushPromises()
}

function emittedAt(wrapper: ReturnType<typeof mountArea>, i = -1) {
  return wrapper.emitted('update:modelValue')?.at(i)?.[0]
}

const ok = (entryId: string, name: string, handle = 'hero') => ({
  status: 'ok',
  displayText: name,
  handle,
  name,
  typeId: 't',
  entryId,
})

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
})

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(resolveMention).mockReset()
  vi.mocked(resolveMentionIds).mockReset().mockResolvedValue([])
  vi.mocked(listDerivedAliases).mockReset().mockResolvedValue([])
})

/** Mounts with a stored string, waits out the resolve debounce and returns the wrapper. */
async function mountResolved(modelValue: string, results: unknown[]) {
  vi.mocked(resolveMentionIds).mockResolvedValue(results as never)
  const wrapper = mountArea({ modelValue })
  await vi.waitFor(() => expect(resolveMentionIds).toHaveBeenCalled(), { timeout: 3000 })
  await flushPromises()
  return wrapper
}

describe('MentionTextarea display', () => {
  it('shows the display text in the textarea and the mirror, and keeps the token in the stored value', async () => {
    const wrapper = await mountResolved(`見 ${T('e:e1')} 後`, [ok('e1', '林默')])
    expect(wrapper.find('textarea').element.value).toBe('見 林默 後')
    expect(wrapper.find('.mt-mirror').text()).toBe('見 林默 後')
    expect(wrapper.find('.mt-token').text()).toBe('林默')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('shows the same display text while focused and returns to the rendered view on blur', async () => {
    const wrapper = await mountResolved(`見 ${T('e:e1')} 後`, [ok('e1', '林默')])
    const area = wrapper.find('textarea')
    await area.trigger('focus')
    expect(wrapper.find('.mt-field').classes()).not.toContain('is-rendered')
    expect(area.element.value).toBe('見 林默 後')
    await area.trigger('blur')
    expect(wrapper.find('.mt-field').classes()).toContain('is-rendered')
    expect(area.element.value).toBe('見 林默 後')
  })

  it('shows a placeholder until the mention is resolved, without blocking editing', async () => {
    const wrapper = mountArea({ modelValue: `見 ${T('e:e1')}` })
    expect(wrapper.find('.mt-mirror').text()).toBe(`見 ${PENDING}`)
    await edit(wrapper, `見 ${PENDING}字`, 6 + PENDING.length)
    expect(emittedAt(wrapper)).toBe(`見 ${T('e:e1')}字`)
  })

  it('keeps a missing reference as a broken anchor with its placeholder', async () => {
    const wrapper = await mountResolved(`甲${T('e:e9')}乙`, [
      { status: 'entryMissing', displayText: '', handle: '', name: '', typeId: '', entryId: 'e9' },
    ])
    expect(wrapper.find('.mt-token.is-missing').text()).toBe(GONE_ENTRY)
    expect(wrapper.find('textarea').element.value).toBe(`甲${GONE_ENTRY}乙`)
  })

  it('shows a legacy literal @handle as typed and makes no resolution call for it', async () => {
    const wrapper = mountArea({ modelValue: '見 @hero' })
    await flushPromises()
    await new Promise((r) => setTimeout(r, 250))
    expect(wrapper.find('.mt-token').exists()).toBe(false)
    expect(wrapper.find('textarea').element.value).toBe('見 @hero')
    expect(resolveMentionIds).not.toHaveBeenCalled()
  })

  it('updates the shown names when the resolution arrives later, without emitting', async () => {
    vi.mocked(resolveMentionIds).mockResolvedValue([ok('e1', '林默改名')] as never)
    const wrapper = mountArea({ modelValue: `見 ${T('e:e1')}` })
    await vi.waitFor(() => expect(wrapper.find('.mt-token').text()).toBe('林默改名'), { timeout: 3000 })
    expect(wrapper.find('textarea').element.value).toBe('見 林默改名')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('requests resolution for the distinct stored refs after the debounce', async () => {
    vi.useFakeTimers()
    vi.mocked(resolveMentionIds).mockResolvedValue([ok('e1', '林默'), { status: 'entryMissing', displayText: '', handle: '', name: '', typeId: '', entryId: 'e9' }] as never)
    mountArea({ modelValue: `${T('e:e1')}與${T('e:e9')}${T('e:e1')}` })
    await vi.advanceTimersByTimeAsync(250)
    expect(resolveMentionIds).toHaveBeenCalledWith([{ entryId: 'e1' }, { entryId: 'e9' }])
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

describe('MentionTextarea edits around anchors', () => {
  it('emits the stored token with the anchor kept when text is typed after it', async () => {
    const wrapper = await mountResolved(`${T('e:e1')}`, [ok('e1', '林默')])
    await edit(wrapper, '林默x', 3)
    expect(emittedAt(wrapper)).toBe(`${T('e:e1')}x`)
  })

  it('shifts the anchor when text is typed before it', async () => {
    const wrapper = await mountResolved(`${T('e:e1')}`, [ok('e1', '林默')])
    await edit(wrapper, 'a林默', 1)
    expect(emittedAt(wrapper)).toBe(`a${T('e:e1')}`)
    expect(wrapper.find('.mt-token').text()).toBe('林默')
  })

  it('turns the anchor into plain text when typing inside it', async () => {
    const wrapper = await mountResolved(`見 ${T('e:e1')} 後`, [ok('e1', '林默')])
    await edit(wrapper, '見 林x默 後', 4)
    expect(emittedAt(wrapper)).toBe('見 林x默 後')
    expect(wrapper.find('.mt-token').exists()).toBe(false)
  })

  it('keeps an undo that restores the old text as plain text', async () => {
    const wrapper = await mountResolved(`見 ${T('e:e1')} 後`, [ok('e1', '林默')])
    await edit(wrapper, '見 林 後', 3)
    await edit(wrapper, '見 林默 後', 4)
    expect(emittedAt(wrapper)).toBe('見 林默 後')
    expect(wrapper.find('.mt-token').exists()).toBe(false)
  })

  it('strips stray private-use characters from a paste and keeps the anchors', async () => {
    const wrapper = await mountResolved(`${T('e:e1')}`, [ok('e1', '林默')])
    await edit(wrapper, `林默${O}@x${C}`, 6)
    expect(emittedAt(wrapper)).toBe(`${T('e:e1')}@x`)
    expect(wrapper.find('textarea').element.value).toBe('林默@x')
  })

  it('keeps a pasted @ as plain text', async () => {
    const wrapper = mountArea()
    await edit(wrapper, 'mail@hero.com', 13)
    expect(emittedAt(wrapper)).toBe('mail@hero.com')
  })
})

describe('MentionTextarea IME composition', () => {
  it('does not emit or rewrite the value during composition and applies the result on compositionend', async () => {
    const wrapper = await mountResolved(`見 ${T('e:e1')}`, [ok('e1', '林默')])
    const area = wrapper.find('textarea')
    await area.trigger('focus')
    await area.trigger('compositionstart')
    area.element.value = '見 林默ni'
    area.element.setSelectionRange(6, 6)
    await area.trigger('input', { isComposing: true })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(area.element.value).toBe('見 林默ni')
    await area.trigger('compositionend')
    await flushPromises()
    expect(emittedAt(wrapper)).toBe(`見 ${T('e:e1')}ni`)
    expect(wrapper.find('.mt-token').text()).toBe('林默')
  })

  it('does not open the list while IME composition is active', async () => {
    const wrapper = mountArea()
    await wrapper.find('textarea').trigger('compositionstart')
    await type(wrapper, '@', true)
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    expect(resolveMentionIds).not.toHaveBeenCalled()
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

describe('MentionTextarea entry picker', () => {
  it('opens the entry list after @ and inserts an anchor for the chosen entry', async () => {
    const wrapper = mountArea()
    await type(wrapper, '見 @')
    const options = wrapper.findAll('[role="option"]')
    expect(options.map((o) => o.text())).toEqual(['林默@hero', '沈舟@ann'])
    expect(wrapper.find('textarea').attributes('aria-expanded')).toBe('true')
    const area = wrapper.find('textarea')
    await area.trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.find('[role="option"].is-active').text()).toContain('沈舟')
    await area.trigger('keydown', { key: 'Enter' })
    expect(emittedAt(wrapper)).toBe(`見 ${T('e:e2')}`)
    expect(area.element.value).toBe('見 沈舟')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('inserts with Tab and closes on Escape', async () => {
    const wrapper = mountArea()
    await type(wrapper, '@')
    await wrapper.find('textarea').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
    await type(wrapper, '@h')
    await wrapper.find('textarea').trigger('keydown', { key: 'Tab' })
    expect(emittedAt(wrapper)).toBe(T('e:e1'))
    expect(wrapper.find('textarea').element.value).toBe('林默')
  })

  it('lists the derived alias keys after the handle and a colon, and inserts an alias anchor', async () => {
    vi.mocked(resolveMention).mockResolvedValue({ status: 'resolved', entryId: 'e1', display: '林默', kind: { type: 'name' } })
    vi.mocked(listDerivedAliases).mockResolvedValue([
      { key: 'k', relationId: 'r9', side: 'target', otherEntryId: 'e2', otherHandle: 'ann', head: '徒弟', values: [{ id: 'v', text: '甲', sort: 0 }], valueIds: ['v'] },
    ])
    const wrapper = mountArea()
    await type(wrapper, '@hero:')
    expect(resolveMention).toHaveBeenCalledWith('@hero')
    expect(listDerivedAliases).toHaveBeenCalledWith('e1')
    expect(wrapper.find('[role="option"]').text()).toContain('徒弟:ann')
    await wrapper.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(emittedAt(wrapper)).toBe(T('a:e1:v'))
    expect(wrapper.find('textarea').element.value).toBe('甲')
  })
})

describe('MentionTextarea alias picker', () => {
  const aliases = [
    {
      key: 'k',
      relationId: 'r9',
      side: 'target',
      otherEntryId: 'e2',
      otherHandle: 'ann',
      head: '徒弟',
      values: [
        { id: 'v1', text: '甲', sort: 0 },
        { id: 'v2', text: '乙', sort: 1 },
      ],
      valueIds: ['v1', 'v2'],
    },
  ]

  it('opens for an anchor clicked while unfocused, listing the entry name and its alias values', async () => {
    vi.mocked(listDerivedAliases).mockResolvedValue(aliases as never)
    const wrapper = await mountResolved(`見 ${T('e:e1')}`, [ok('e1', '林默')])
    await wrapper.find('.mt-token').trigger('mousedown')
    await flushPromises()
    const dialog = wrapper.find('[role="dialog"]')
    expect(dialog.attributes('aria-label')).toBe('引用 林默 Mention 林默')
    const radios = wrapper.findAll('input[type="radio"]')
    expect(radios.map((r) => r.element.getAttribute('value'))).toEqual([
      'e:e1',
      'a:e1:v1',
      'a:e1:v2',
    ])
    expect(dialog.text()).toContain('只影響此處引用,匯出時顯示所選別名。')
    expect(dialog.text()).toContain('關係 Relation:ann')
  })

  it('opens when the textarea caret lands inside an anchor', async () => {
    vi.mocked(listDerivedAliases).mockResolvedValue([])
    const wrapper = await mountResolved(`見 ${T('e:e1')}`, [ok('e1', '林默')])
    const area = wrapper.find('textarea')
    await area.trigger('focus')
    area.element.setSelectionRange(3, 3)
    await area.trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
  })

  it('swaps the anchor to the chosen alias value and its display text', async () => {
    vi.mocked(listDerivedAliases).mockResolvedValue(aliases as never)
    const wrapper = await mountResolved(`見 ${T('e:e1')} 後`, [ok('e1', '林默')])
    await wrapper.find('.mt-token').trigger('mousedown')
    await flushPromises()
    await wrapper.findAll('input[type="radio"]')[2].trigger('change')
    expect(emittedAt(wrapper)).toBe(`見 ${T('a:e1:v2')} 後`)
    expect(wrapper.find('textarea').element.value).toBe('見 乙 後')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('switches back to the entry name', async () => {
    vi.mocked(listDerivedAliases).mockResolvedValue(aliases as never)
    const wrapper = await mountResolved(`${T('a:e1:v1')}`, [ok('e1', '林默')])
    await wrapper.find('.mt-token').trigger('mousedown')
    await flushPromises()
    await wrapper.findAll('input[type="radio"]')[0].trigger('change')
    expect(emittedAt(wrapper)).toBe(T('e:e1'))
  })

  it('closes on Escape without changing the anchor', async () => {
    vi.mocked(listDerivedAliases).mockResolvedValue(aliases as never)
    const wrapper = await mountResolved(`${T('e:e1')}`, [ok('e1', '林默')])
    await wrapper.find('.mt-token').trigger('mousedown')
    await flushPromises()
    await wrapper.find('[role="dialog"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })
})
