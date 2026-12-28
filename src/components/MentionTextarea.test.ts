import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { convertLiteralMentions, resolveMention, resolveMentionIds, resolveMentions, type IdResolution, type SlotValue } from '@/api/mention'
import { listEntrySummaries } from '@/api/summary'
import { listDerivedAliases, listRelationEnds, type DerivedAlias } from '@/api/timeline'
import MentionTextarea from './MentionTextarea.vue'

vi.mock('@/api/mention', () => ({
  resolveMention: vi.fn(),
  resolveMentionIds: vi.fn(),
  resolveMentions: vi.fn(),
  convertLiteralMentions: vi.fn(),
}))
vi.mock('@/api/timeline', () => ({ listDerivedAliases: vi.fn(), listRelationEnds: vi.fn(), listSharedAliases: vi.fn(async () => []) }))
vi.mock('@/api/summary', () => ({ listEntrySummaries: vi.fn() }))

const O = ''
const C = ''
const T = (body: string) => `${O}${body}${C}`
const GONE_ENTRY = '〔已刪除條目〕 〔Entry removed〕'
const mounted: { unmount: () => void }[] = []

/** Entry e1 is 林默 (hero). It holds values v1 and v2 under the key 師徒:ann, so `{{ann:師徒:hero:2}}` names v2. */
const NAMES: Record<string, { name: string; handle: string }> = {
  e1: { name: '林默', handle: 'hero' },
  e2: { name: '沈舟', handle: 'ann' },
}
const VALUES: Record<string, string> = { v1: '師父', v2: '徒弟' }
const HERO_ALIASES = [
  {
    key: 'k1',
    relationId: 'r1',
    side: 'source',
    otherEntryId: 'e2',
    otherHandle: 'ann',
    head: '師徒',
    values: [
      { id: 'v1', text: '師父', sort: 0 },
      { id: 'v2', text: '徒弟', sort: 1 },
    ],
    valueIds: ['v1', 'v2'], aliasesEnabled: true,
  },
] as DerivedAlias[]

/** Fields of e1: 年齡 holds 17, 稱號 is empty. */
const SLOTS: Record<string, SlotValue> = {
  age: { name: '年齡', kind: 'NUMBER', optionsJson: '{"unit":"歲"}', valueJson: '17' },
  title: { name: '稱號', kind: 'TEXT', optionsJson: null, valueJson: null },
}

/** Fake backend: resolves ids and converts literals the way mention_convert_literals does for these handles. */
function resolveIds(refs: { entryId: string; aliasValueId?: string; slotId?: string }[]): IdResolution[] {
  return refs.map((ref): IdResolution => {
    const entry = NAMES[ref.entryId]
    if (!entry) {
      return { status: 'entryMissing', displayText: null, handle: null, name: null, typeId: null, entryId: ref.entryId, literal: null, slot: null }
    }
    if (ref.slotId) {
      const slot = SLOTS[ref.slotId]
      const base = { displayText: null, handle: entry.handle, name: entry.name, typeId: 't', entryId: ref.entryId }
      if (!slot) return { ...base, status: 'slotMissing', literal: null, slot: null }
      return { ...base, status: 'ok', literal: `{{${entry.handle}.${slot.name}}}`, slot }
    }
    if (ref.aliasValueId) {
      const text = VALUES[ref.aliasValueId]
      if (!text) return { status: 'aliasMissing', displayText: null, handle: null, name: null, typeId: null, entryId: ref.entryId, literal: null, slot: null }
      return { status: 'ok', displayText: text, handle: entry.handle, name: entry.name, typeId: 't', entryId: ref.entryId, literal: null, slot: null }
    }
    return { status: 'ok', displayText: entry.name, handle: entry.handle, name: entry.name, typeId: 't', entryId: ref.entryId, literal: null, slot: null }
  })
}

/** Like the backend, a legacy `@` handle runs on through letters, digits and CJK, so `@hero後` is not a mention. */
function convertFake(texts: string[]): string[] {
  return texts.map((t) =>
    t
      .replace(/(?:@hero:師徒:ann:([12])|\{\{ann:師徒:hero:([12])\}\})/gu, (_, a: string, b: string) => T(`a:e1:v${a ?? b}`))
      .replace(/(?:@hero(?![\p{L}\p{N}_:：])|\{\{hero\}\})/gu, T('e:e1'))
      .replace(/(?:@ann(?![\p{L}\p{N}_])|\{\{ann\}\})/gu, T('e:e2')),
  )
}

/** Feeds each update back as the prop, as the parent's v-model does. */
function mountArea(props: Record<string, unknown> = {}) {
  const wrapper = mount(MentionTextarea, {
    props: {
      modelValue: '',
      inputId: 'm-1',
      ...props,
      'onUpdate:modelValue': (value: string) => wrapper.setProps({ modelValue: value }),
    },
  })
  mounted.push(wrapper)
  return wrapper
}

type Wrapper = ReturnType<typeof mountArea>

async function focus(wrapper: Wrapper) {
  await wrapper.find('textarea').trigger('focus')
  await flushPromises()
}

async function blur(wrapper: Wrapper) {
  await wrapper.find('textarea').trigger('blur')
  await flushPromises()
}

/** Types into the textarea the way the browser reports it, with the caret at `caret` (the end by default). */
async function type(wrapper: Wrapper, value: string, caret = value.length, isComposing = false) {
  const area = wrapper.find('textarea')
  area.element.value = value
  area.element.setSelectionRange(caret, caret)
  await area.trigger('input', { isComposing })
  await flushPromises()
}

async function press(wrapper: Wrapper, key: string) {
  await wrapper.find('textarea').trigger('keydown', { key })
  await flushPromises()
}

function text(wrapper: Wrapper) {
  return wrapper.find('textarea').element.value
}

function emittedAt(wrapper: Wrapper, i = -1) {
  return wrapper.emitted('update:modelValue')?.at(i)?.[0]
}

function optionTexts(wrapper: Wrapper) {
  return wrapper.findAll('.mt-option').map((li) => li.find('span').text())
}

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
})

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(resolveMentionIds).mockImplementation(async (refs) => resolveIds(refs))
  vi.mocked(resolveMention).mockImplementation(async (value) => {
    const handle = value.replace(/^@|^\{\{|\}\}$/g, '')
    const hit = Object.entries(NAMES).find(([, v]) => v.handle === handle)
    return hit
      ? { status: 'resolved', entryId: hit[0], display: NAMES[hit[0]].name, kind: { type: 'name' } }
      : { status: 'unresolved', reason: { code: 'unknownHandle' } }
  })
  vi.mocked(listDerivedAliases).mockImplementation(async (id) => (id === 'e1' ? HERO_ALIASES : []))
  vi.mocked(listRelationEnds).mockImplementation(async (id) =>
    id === 'e2' ? [{ relation: { id: 'r1', sourceEntryId: 'e2', targetEntryId: 'e1', kind: '師徒' } }] as never : [],
  )
  vi.mocked(listEntrySummaries).mockResolvedValue([
    { id: 'e1', name: '林默', handle: 'hero' },
    { id: 'e2', name: '沈舟', handle: 'ann' },
  ] as unknown as Awaited<ReturnType<typeof listEntrySummaries>>)
  vi.mocked(resolveMentions).mockImplementation(async (texts) => Promise.all(texts.map((t) => resolveMention(t))))
  vi.mocked(convertLiteralMentions).mockImplementation(async (texts) => convertFake(texts))
})

describe('MentionTextarea rendered view', () => {
  it('shows the names unfocused, and keeps the token in the stored value', async () => {
    const wrapper = mountArea({ modelValue: `見 ${T('e:e1')} 後` })
    await vi.waitFor(() => expect(wrapper.find('.mt-token').text()).toBe('林默'))
    expect(text(wrapper)).toBe('見 林默 後')
    expect(emittedAt(wrapper)).toBeUndefined()
  })

  it('shows a placeholder for a removed entry and keeps its token on blur', async () => {
    const wrapper = mountArea({ modelValue: T('e:gone') })
    await focus(wrapper)
    expect(text(wrapper)).toBe(GONE_ENTRY)
    await blur(wrapper)
    await vi.waitFor(() => expect(text(wrapper)).toBe(GONE_ENTRY))
    expect(emittedAt(wrapper)).toBeUndefined()
  })

  it('marks an unresolved literal as broken unfocused, and leaves a resolved one plain', async () => {
    const wrapper = mountArea({ modelValue: '{{nobody}} 和 {{hero}}' })
    await vi.waitFor(() => expect(wrapper.find('.is-missing').exists()).toBe(true))
    expect(wrapper.findAll('.is-missing').map((s) => s.text())).toEqual(['{{nobody}}'])
    expect(wrapper.findAll('.mt-token')).toHaveLength(1)
    expect(emittedAt(wrapper)).toBeUndefined()
  })

  it('shows a field value, the name of an empty field muted, and the literals while focused', async () => {
    const wrapper = mountArea({ modelValue: `年齡 ${T('s:e1:age')}，稱號 ${T('s:e1:title')}` })
    await vi.waitFor(() => expect(text(wrapper)).toBe('年齡 17 歲，稱號 稱號'))
    expect(wrapper.findAll('.mt-token.is-empty').map((s) => s.text())).toEqual(['稱號'])
    expect(wrapper.find('.is-missing').exists()).toBe(false)
    await focus(wrapper)
    expect(text(wrapper)).toBe('年齡 {{hero.年齡}}，稱號 {{hero.稱號}}')
    await blur(wrapper)
    await vi.waitFor(() => expect(text(wrapper)).toBe('年齡 17 歲，稱號 稱號'))
    expect(emittedAt(wrapper)).toBeUndefined()
  })

  it('marks the field readonly when disabled', () => {
    const wrapper = mountArea({ disabled: true })
    expect(wrapper.find('textarea').element.readOnly).toBe(true)
    expect(wrapper.find('.mt-field').classes()).toContain('is-readonly')
  })

  it('keeps the mirror one line taller when the text ends with a newline', () => {
    const wrapper = mountArea({ modelValue: 'a\n' })
    expect(wrapper.find('.mt-mirror').element.textContent).toBe('a\n ')
  })
})

describe('MentionTextarea focus and blur', () => {
  it('shows the literal form while focused', async () => {
    const wrapper = mountArea({ modelValue: `見 ${T('e:e1')} 後` })
    await focus(wrapper)
    expect(text(wrapper)).toBe('見 {{hero}} 後')
    expect(wrapper.find('.mt-field').classes()).toContain('is-editing')
  })

  it('shows the alias literal with its index while focused', async () => {
    const wrapper = mountArea({ modelValue: T('a:e1:v2') })
    await focus(wrapper)
    expect(text(wrapper)).toBe('{{ann:師徒:hero:2}}')
  })

  it('renders again on blur', async () => {
    const wrapper = mountArea({ modelValue: `見 ${T('e:e1')} 後` })
    await focus(wrapper)
    await blur(wrapper)
    await vi.waitFor(() => expect(text(wrapper)).toBe('見 林默 後'))
    expect(wrapper.find('.mt-field').classes()).not.toContain('is-editing')
  })

  it('stores nothing when focusing and blurring unchanged text', async () => {
    const wrapper = mountArea({ modelValue: T('e:e1') })
    await focus(wrapper)
    await blur(wrapper)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(convertLiteralMentions).not.toHaveBeenCalled()
  })

  it('round-trips a token, an alias with its index, and mentions next to text without loss', async () => {
    const stored = `見${T('e:e1')}後${T('a:e1:v2')}末${T('e:e2')}`
    const wrapper = mountArea({ modelValue: stored })
    await focus(wrapper)
    expect(text(wrapper)).toBe('見{{hero}}後{{ann:師徒:hero:2}}末{{ann}}')
    await type(wrapper, '見{{hero}}後{{ann:師徒:hero:2}}末{{ann}}好')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(`${stored}好`)
  })

  it('stores nothing when focus and blur leave the mixed text unchanged', async () => {
    const stored = `見${T('e:e1')}後${T('a:e1:v2')}末${T('e:e2')}`
    const wrapper = mountArea({ modelValue: stored })
    await focus(wrapper)
    await blur(wrapper)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('keeps a braced token followed by a colon as one token and the colon as text', async () => {
    const wrapper = mountArea({ modelValue: T('e:e1') })
    await focus(wrapper)
    await type(wrapper, '{{hero}}:師徒')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(`${T('e:e1')}:師徒`)
  })

  it('converts a literal typed on blur into a token', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '見 {{hero}} 後')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(`見 ${T('e:e1')} 後`)
  })

  it('converts a typed alias literal with its index on blur', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '{{ann:師徒:hero:2}}')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(T('a:e1:v2'))
  })

  it('still converts a legacy @ alias literal typed on blur', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '@hero:師徒:ann:2')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(T('a:e1:v2'))
  })

  it('keeps an unresolved literal as plain text', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '{{nobody}} 好')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe('{{nobody}} 好')
  })

  it('drops the anchor of a token whose text was edited, and converts the new text', async () => {
    const wrapper = mountArea({ modelValue: T('e:e1') })
    await focus(wrapper)
    await type(wrapper, '{{ann}}')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(T('e:e2'))
  })

  it('keeps a token typed-around when text is added after it', async () => {
    const wrapper = mountArea({ modelValue: T('e:e1') })
    await focus(wrapper)
    await type(wrapper, '{{hero}}很好')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(`${T('e:e1')}很好`)
  })
})

describe('MentionTextarea alias menu', () => {
  it('opens the alias menu from a click on a rendered mention and stores the chosen value', async () => {
    const wrapper = mountArea({ modelValue: T('e:e1') })
    await vi.waitFor(() => expect(wrapper.find('.mt-token').text()).toBe('林默'))
    await wrapper.find('.mt-token').trigger('mousedown')
    await flushPromises()
    expect(wrapper.find('.mt-menu').exists()).toBe(true)
    expect(wrapper.find('.mt-field').classes()).not.toContain('is-editing')
    await wrapper.find('input[value="a:e1:v2"]').trigger('change')
    expect(emittedAt(wrapper)).toBe(T('a:e1:v2'))
  })

  it('closes on a press outside the field', async () => {
    const wrapper = mount(MentionTextarea, {
      props: { modelValue: T('e:e1'), inputId: 'm-3' },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await vi.waitFor(() => expect(wrapper.find('.mt-token').text()).toBe('林默'))
    await wrapper.find('.mt-token').trigger('mousedown')
    await flushPromises()
    expect(wrapper.find('.mt-menu').exists()).toBe(true)
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await flushPromises()
    expect(wrapper.find('.mt-menu').exists()).toBe(false)
  })

  it('closes when editing starts', async () => {
    const wrapper = mountArea({ modelValue: T('e:e1') })
    await vi.waitFor(() => expect(wrapper.find('.mt-token').text()).toBe('林默'))
    await wrapper.find('.mt-token').trigger('mousedown')
    await flushPromises()
    await focus(wrapper)
    expect(wrapper.find('.mt-menu').exists()).toBe(false)
  })

  it('starts editing when the rendered text outside a mention is clicked', async () => {
    const wrapper = mount(MentionTextarea, {
      props: { modelValue: `${T('e:e1')}後`, inputId: 'm-2' },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await vi.waitFor(() => expect(wrapper.find('.mt-token').text()).toBe('林默'))
    await wrapper.find('.mt-mirror span:not(.mt-token)').trigger('mousedown')
    await flushPromises()
    expect(text(wrapper)).toBe('{{hero}}後')
  })
})

describe('MentionTextarea picker', () => {
  it('offers a plain @ or the braced mention after a typed @', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '@')
    expect(optionTexts(wrapper)).toEqual(['@', '{{…}}'])
  })

  it('offers the same after a full-width ＠, and keeps its width as plain text', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '見＠')
    expect(optionTexts(wrapper)).toEqual(['＠', '{{…}}'])
    await press(wrapper, 'Enter')
    expect(text(wrapper)).toBe('見＠')
  })

  it('lists every entry matching the name or the handle after {{', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '{{h')
    expect(optionTexts(wrapper)).toEqual(['林默'])
    await type(wrapper, '{{n')
    expect(optionTexts(wrapper)).toEqual(['沈舟'])
    await type(wrapper, '{{')
    expect(optionTexts(wrapper)).toEqual(['林默', '沈舟'])
  })

  it('turns a typed @ into braces with the caret inside, then lists the entries', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '見 @')
    await press(wrapper, 'ArrowDown')
    await press(wrapper, 'Enter')
    expect(text(wrapper)).toBe('見 {{}}')
    expect(wrapper.find('textarea').element.selectionStart).toBe(4)
    expect(optionTexts(wrapper)).toEqual(['林默', '沈舟'])
  })

  it('opens the entries at the caret with Ctrl+J, inside new braces', async () => {
    const wrapper = mountArea({ modelValue: '好' })
    await focus(wrapper)
    await wrapper.find('textarea').trigger('keydown', { key: 'j', ctrlKey: true })
    await flushPromises()
    expect(text(wrapper)).toBe('{{}}好')
    expect(wrapper.find('textarea').element.selectionStart).toBe(2)
    expect(optionTexts(wrapper)).toEqual(['林默', '沈舟'])
  })

  it('takes the entry on Enter, and its relations after a colon, the plain entry first', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '{{a')
    await press(wrapper, 'Enter')
    expect(text(wrapper)).toBe('{{ann}}')
    expect(wrapper.find('.mt-picker').exists()).toBe(false)
    await type(wrapper, '{{a')
    await type(wrapper, '{{a:')
    expect(text(wrapper)).toBe('{{ann:}}')
    expect(optionTexts(wrapper)).toEqual(['{{ann}}', '師徒:hero'])
    await press(wrapper, 'Enter')
    expect(text(wrapper)).toBe('{{ann}}')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(T('e:e2'))
  })

  it('closes a typed {{ itself, and lists the entries for a name from an input method', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    const area = wrapper.find('textarea')
    const put = (value: string, caret: number) => {
      area.element.value = value
      area.element.setSelectionRange(caret, caret)
    }
    put('見{{', 3)
    await area.trigger('input', { inputType: 'insertText' })
    await flushPromises()
    expect(text(wrapper)).toBe('見{{}}')
    expect(area.element.selectionStart).toBe(3)
    // The last input comes before the end of the composition in one engine, after it in another.
    for (const inputLast of [false, true]) {
      await area.trigger('compositionstart')
      put('見{{林}}', 4)
      if (!inputLast) await area.trigger('input', { isComposing: true, inputType: 'insertCompositionText' })
      await area.trigger('compositionend')
      if (inputLast) await area.trigger('input', { inputType: 'insertFromComposition' })
      await flushPromises()
      expect(optionTexts(wrapper)).toEqual(['林默'])
    }
    await press(wrapper, 'Enter')
    expect(text(wrapper)).toBe('見{{hero}}')
  })

  it('hands prose with a picked mention to its editor at once, before any blur', async () => {
    const wrapper = mountArea({ variant: 'prose' })
    await focus(wrapper)
    await type(wrapper, '見{{a')
    await press(wrapper, 'Enter')
    expect(emittedAt(wrapper)).toBe(`見${T('e:e2')}`)
  })

  it('lists every value of the chosen kind with its position, and inserts the index', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '{{a')
    await type(wrapper, '{{a:')
    await press(wrapper, 'ArrowDown')
    await press(wrapper, 'Enter')
    expect(text(wrapper)).toBe('{{ann:師徒:hero:}}')
    expect(optionTexts(wrapper)).toEqual(['師父', '徒弟', '師徒'])
    expect(wrapper.findAll('.mt-option small').map((s) => s.text()).slice(0, 2)).toEqual(['1', '2'])
    await press(wrapper, 'ArrowDown')
    await press(wrapper, 'Enter')
    expect(text(wrapper)).toBe('{{ann:師徒:hero:2}}')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(T('a:e1:v2'))
  })

  it('filters values by a typed index', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '{{ann:師徒:hero:2')
    expect(optionTexts(wrapper)).toEqual(['徒弟'])
    await press(wrapper, 'Enter')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(T('a:e1:v2'))
  })

  it('moves the active option with the arrow keys and closes on Escape', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '@')
    await press(wrapper, 'ArrowDown')
    expect(wrapper.findAll('.mt-option')[1].classes()).toContain('is-active')
    await press(wrapper, 'Escape')
    expect(wrapper.find('.mt-picker').exists()).toBe(false)
  })

  it('does not open while composing, and keeps the text until composition ends', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await wrapper.find('textarea').trigger('compositionstart')
    await type(wrapper, '{{h', 3, true)
    expect(wrapper.find('.mt-picker').exists()).toBe(false)
    expect(text(wrapper)).toBe('{{h')
  })

  it('does not advance the open picker on Enter during composition', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '{{h')
    await wrapper.find('textarea').trigger('keydown', { key: 'Enter', isComposing: true })
    await flushPromises()
    expect(text(wrapper)).toBe('{{h')
    expect(wrapper.find('.mt-picker').exists()).toBe(true)
  })

  it('does not reach stage three from a key typed during composition', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await wrapper.find('textarea').trigger('compositionstart')
    await type(wrapper, '{{ann:師徒:hero:', undefined, true)
    expect(wrapper.find('.mt-picker').exists()).toBe(false)
  })
})

describe('MentionTextarea edits', () => {
  it('reports an edit at once, so a save needs no blur', async () => {
    const wrapper = mountArea()
    await focus(wrapper)
    await type(wrapper, '段落')
    expect(wrapper.emitted('update:modelValue')).toEqual([['段落']])
    await blur(wrapper)
    expect(wrapper.emitted('update:modelValue')).toHaveLength(1)
  })

  it('takes an external value while not editing', async () => {
    const wrapper = mountArea({ modelValue: 'a' })
    await wrapper.setProps({ modelValue: `${T('e:e2')}` })
    await vi.waitFor(() => expect(wrapper.find('.mt-token').text()).toBe('沈舟'))
  })
})

describe('MentionTextarea prose variant', () => {
  it('marks the field as prose and keeps the frame-less default otherwise', () => {
    expect(mountArea({ variant: 'prose' }).find('.mt-field').classes()).toContain('is-prose')
    expect(mountArea().find('.mt-field').classes()).not.toContain('is-prose')
  })

  it('reports each typed change at once, with mentions still as tokens', async () => {
    const wrapper = mountArea({ variant: 'prose', modelValue: T('e:e2') })
    await vi.waitFor(() => expect(wrapper.find('.mt-token').text()).toBe('沈舟'))
    await focus(wrapper)
    await type(wrapper, `${text(wrapper)}走`)
    expect(emittedAt(wrapper)).toBe(`${T('e:e2')}走`)
  })

  it('keeps a literal @ typed in prose as text until blur converts it', async () => {
    const wrapper = mountArea({ variant: 'prose' })
    await focus(wrapper)
    await type(wrapper, '見@hero')
    expect(emittedAt(wrapper)).toBe('見@hero')
    await blur(wrapper)
    expect(emittedAt(wrapper)).toBe(`見${T('e:e1')}`)
  })
})

/** Moves the caret the way the browser does, then reports the selection change. */
async function moveCaret(wrapper: Wrapper, at: number) {
  wrapper.find('textarea').element.setSelectionRange(at, at)
  document.dispatchEvent(new Event('selectionchange'))
  await flushPromises()
}

function dimmedTexts(wrapper: Wrapper) {
  return wrapper.findAll('.mt-mirror .is-dim').map((span) => span.element.textContent)
}

describe('MentionTextarea focus paragraph dimming', () => {
  it('dims every paragraph except the one holding the caret while editing', async () => {
    const wrapper = mountArea({ variant: 'prose', focusParagraph: true, modelValue: 'one\ntwo\nthree' })
    await focus(wrapper)
    await moveCaret(wrapper, 5)
    expect(wrapper.find('.mt-field').classes()).toContain('is-dimming')
    expect(dimmedTexts(wrapper)).toEqual(['one\n', '\nthree'])
    expect(wrapper.find('.mt-mirror').element.textContent).toBe('one\ntwo\nthree')
  })

  it('moves the lit paragraph with the caret', async () => {
    const wrapper = mountArea({ variant: 'prose', focusParagraph: true, modelValue: 'one\ntwo\nthree' })
    await focus(wrapper)
    await moveCaret(wrapper, 10)
    expect(dimmedTexts(wrapper)).toEqual(['one\ntwo\n'])
  })

  it('keeps a trailing newline as a glyph in the mirror', async () => {
    const wrapper = mountArea({ variant: 'prose', focusParagraph: true, modelValue: 'one\n' })
    await focus(wrapper)
    await moveCaret(wrapper, 0)
    expect(wrapper.find('.mt-mirror').element.textContent).toBe('one\n ')
  })

  it('does not dim before the field has focus', async () => {
    const wrapper = mountArea({ variant: 'prose', focusParagraph: true, modelValue: 'one\ntwo' })
    expect(wrapper.find('.mt-field').classes()).not.toContain('is-dimming')
    expect(dimmedTexts(wrapper)).toEqual([])
  })

  it('does not dim without the focus paragraph prop', async () => {
    const wrapper = mountArea({ variant: 'prose', modelValue: 'one\ntwo' })
    await focus(wrapper)
    await moveCaret(wrapper, 5)
    expect(wrapper.find('.mt-field').classes()).not.toContain('is-dimming')
    expect(dimmedTexts(wrapper)).toEqual([])
  })
})
