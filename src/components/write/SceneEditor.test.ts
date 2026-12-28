import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getManuscriptTree, replaceMentions, setManuscriptBody, type ManuscriptNode } from '@/api/manuscript'
import { convertLiteralMentions, resolveMentionIds } from '@/api/mention'
import { getSetting, setSetting } from '@/api/registry'
import MentionTextarea from '@/components/MentionTextarea.vue'
import { useDirtyStore } from '@/stores/dirty'
import { useSettingsStore, type Autosave } from '@/stores/settings'
import { useSnapshotSettingsStore } from '@/stores/snapshotSettings'
import { useToastStore } from '@/stores/toast'
import { encodeBody } from '@/utils/manuscriptText'
import SceneEditor from './SceneEditor.vue'
import { PROJECT_META_EMPTY, getProjectMeta } from '@/api/projectMeta'
import { setSpellChecking } from '@/api/editor'
import { useEditorDefaultsStore } from '@/stores/editorDefaults'

vi.mock('@/api/manuscript')
vi.mock('@/api/mention', () => ({
  resolveMention: vi.fn(),
  resolveMentionIds: vi.fn(),
  convertLiteralMentions: vi.fn(async (texts: string[]) => texts),
}))
vi.mock('@/api/registry')
vi.mock('@/api/editor', () => ({ setSpellChecking: vi.fn(async () => undefined) }))
vi.mock('@/api/projectMeta', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/projectMeta')>()
  return { ...actual, getProjectMeta: vi.fn(async () => ({ ...actual.PROJECT_META_EMPTY, subjects: [] })) }
})
vi.mock('@/api/timeline', () => ({ listDerivedAliases: vi.fn(async () => []) }))
vi.mock('@/api/summary', () => ({ listEntrySummaries: vi.fn(async () => []) }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }),
}))

const O = '\uE000'
const C = '\uE001'
const T = (body: string) => `${O}${body}${C}`
const DEFAULT_SETTINGS = { mergeWindowMinutes: 30, retention: 200 }

const tree: ManuscriptNode[] = [
  { id: 's1', parentId: 'c1', kind: 'scene', title: '場景 1.1', bodyJson: encodeBody('雨從黃昏'), wordCount: 4, wordCountAll: 4, sort: 0 },
  { id: 's2', parentId: 'c1', kind: 'scene', title: '場景 1.2', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
  { id: 'legacy', parentId: 'c1', kind: 'scene', title: '舊場景', bodyJson: '{"text":"舊格式"}', wordCount: 3, wordCountAll: 4, sort: 2 },
  { id: 'broken', parentId: 'c1', kind: 'scene', title: '壞掉', bodyJson: '{"v":9,"text":"未知"}', wordCount: 0, wordCountAll: 0, sort: 3 },
  {
    id: 'mentions',
    parentId: 'c1',
    kind: 'scene',
    title: '提及',
    bodyJson: encodeBody(`雨${T('e:e1')}走${T('a:e1:v1')}`),
    wordCount: 0,
    wordCountAll: 0,
    sort: 4,
  },
]

let wrapper: VueWrapper | null = null

async function mountEditor(sceneId = 's1') {
  const pinia = createPinia()
  setActivePinia(pinia)
  wrapper = mount(SceneEditor, {
    props: { sceneId, title: '場景' },
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

function textarea() {
  return wrapper!.find<HTMLTextAreaElement>('textarea')
}

/** Focus first, as the browser does. The field ignores input that arrives while it is not editing. */
async function type(value: string) {
  await textarea().trigger('focus')
  await flushPromises()
  await textarea().setValue(value)
}

/** Reports a stored value the way the field does after an edit. */
function reportStored(value: string) {
  wrapper!.findComponent(MentionTextarea).vm.$emit('update:modelValue', value)
}

function lastSave() {
  const calls = vi.mocked(setManuscriptBody).mock.calls
  return calls[calls.length - 1]
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.mocked(getManuscriptTree).mockResolvedValue(tree)
  vi.mocked(setManuscriptBody).mockResolvedValue(undefined)
  vi.mocked(replaceMentions).mockResolvedValue(undefined)
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
  vi.mocked(resolveMentionIds).mockImplementation(async (refs) =>
    refs.map((ref) => ({
      status: 'ok',
      displayText: ref.aliasValueId ? '師父' : '林默',
      handle: 'hero',
      name: '林默',
      typeId: 't',
      entryId: ref.entryId,
      literal: null,
      slot: null,
    })),
  )
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.useRealTimers()
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

describe('SceneEditor load', () => {
  it('shows the title and loads the scene body into a labelled field', async () => {
    await mountEditor('s1')
    expect(getManuscriptTree).toHaveBeenCalledTimes(1)
    expect(wrapper!.find('h1').text()).toBe('場景')
    expect(textarea().element.value).toBe('雨從黃昏')
    expect(textarea().attributes('aria-label')).toBe('場景內容 Scene text')
    expect(wrapper!.find('.mt-field').classes()).not.toContain('is-readonly')
  })

  it('checks spelling as the editor setting says, in the chosen language or the project writing language', async () => {
    vi.mocked(getProjectMeta).mockResolvedValue({ ...PROJECT_META_EMPTY, subjects: [], language: 'zh-TW' })
    await mountEditor('s1')
    expect(textarea().attributes('spellcheck')).toBe('true')
    expect(textarea().attributes('lang')).toBe('zh-TW')
    const editor = useEditorDefaultsStore()
    editor.spellLanguage = 'en-US'
    editor.spellcheck = false
    await flushPromises()
    expect(textarea().attributes('spellcheck')).toBe('false')
    expect(textarea().attributes('lang')).toBe('en-US')
    expect(vi.mocked(setSpellChecking).mock.calls).toContainEqual([true, 'zh-TW'])
    expect(vi.mocked(setSpellChecking).mock.lastCall).toEqual([false, 'en-US'])
  })

  it('reads an empty body for a scene without content', async () => {
    await mountEditor('s2')
    expect(textarea().element.value).toBe('')
  })

  it('reads the legacy placeholder format', async () => {
    await mountEditor('legacy')
    expect(textarea().element.value).toBe('舊格式')
  })

  it('locks the editor and reports a body it cannot decode, without writing it', async () => {
    await mountEditor('broken')
    expect(useToastStore().current?.text).toContain('無法讀取此場景的內容')
    expect(wrapper!.find('.mt-field').classes()).toContain('is-readonly')
    await textarea().trigger('blur')
    const answered = useDirtyStore().confirmDiscard()
    await expect(answered).resolves.toBe(true)
    expect(setManuscriptBody).not.toHaveBeenCalled()
    expect(replaceMentions).not.toHaveBeenCalled()
  })

  it('reports a load failure as a toast and keeps the field locked', async () => {
    vi.mocked(getManuscriptTree).mockRejectedValue({ code: 'sqlite', message: '讀取失敗' })
    await mountEditor('s1')
    expect(useToastStore().current?.text).toBe('讀取失敗')
    expect(wrapper!.find('.mt-field').classes()).toContain('is-readonly')
  })

  it('reports the live counts of the loaded text', async () => {
    await mountEditor('s1')
    expect(wrapper!.emitted('count')!.at(-1)![0]).toEqual({ withoutPunct: 4, withPunct: 4, marks: 0 })
    await type('雨從黃昏，倉庫')
    expect(wrapper!.emitted('count')!.at(-1)![0]).toEqual({ withoutPunct: 6, withPunct: 7, marks: 1 })
  })
})

describe('SceneEditor autosave', () => {
  it('marks the scene dirty on input and saves once after the debounce delay', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    expect(useDirtyStore().isDirty).toBe(true)
    expect(setManuscriptBody).not.toHaveBeenCalled()

    vi.advanceTimersByTime(799)
    expect(setManuscriptBody).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await flushPromises()

    expect(setManuscriptBody).toHaveBeenCalledTimes(1)
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，倉庫'), 6, 7, DEFAULT_SETTINGS)
    expect(useDirtyStore().isDirty).toBe(false)
    expect(wrapper!.emitted('saved')).toHaveLength(1)
  })

  it('forwards the version history settings from the store on each save', async () => {
    await mountEditor('s1')
    await useSnapshotSettingsStore().setMergeWindowMinutes(45)
    await type('雨從黃昏，倉庫')
    vi.advanceTimersByTime(800)
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，倉庫'), 6, 7, { mergeWindowMinutes: 45, retention: 200 })
  })

  it('restarts the delay on each keystroke and saves only the latest text', async () => {
    await mountEditor('s1')
    await type('雨')
    vi.advanceTimersByTime(500)
    await type('雨從')
    vi.advanceTimersByTime(500)
    expect(setManuscriptBody).not.toHaveBeenCalled()
    vi.advanceTimersByTime(300)
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledTimes(1)
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從'), 2, 2, DEFAULT_SETTINGS)
  })

  it('saves at once when focus leaves the scene, and does not save again when the timer fires', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，')
    await textarea().trigger('focusout')
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，'), 4, 5, DEFAULT_SETTINGS)
    vi.advanceTimersByTime(2000)
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledTimes(1)
  })

  it('stores a link typed by hand as a mention, however the save comes about, and once only', async () => {
    vi.mocked(convertLiteralMentions).mockImplementation(async (texts) => texts.map((text) => text.replace('{{hero}}', T('e:e1'))))
    await mountEditor('s1')
    await type('雨{{hero}}走')
    // Ctrl+S, with the caret still in the text.
    await useDirtyStore().saveAll()
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody(`雨${T('e:e1')}走`), 4, 4, DEFAULT_SETTINGS)
    expect(replaceMentions).toHaveBeenCalledWith('s1', [{ entryId: 'e1', aliasId: null, position: 1 }])
    expect(textarea().element.value).toBe('雨{{hero}}走')
    await textarea().trigger('blur')
    await flushPromises()
    vi.advanceTimersByTime(2000)
    await flushPromises()
    expect(useDirtyStore().isDirty).toBe(false)
    expect(setManuscriptBody).toHaveBeenCalledTimes(1)
  })

  it('writes no appearance for a slot link, and counts the positions after it', async () => {
    vi.mocked(convertLiteralMentions).mockImplementation(async (texts) =>
      texts.map((text) => text.replace('{{hero.年齡}}', T('s:e1:age')).replace('{{hero}}', T('e:e1'))),
    )
    await mountEditor('s1')
    await type('{{hero.年齡}}{{hero}}')
    await useDirtyStore().saveAll()
    expect(replaceMentions).toHaveBeenCalledWith('s1', [{ entryId: 'e1', aliasId: null, position: 's:e1:age'.length + 2 }])
  })

  it('keeps the text as typed when the links cannot be read', async () => {
    vi.mocked(convertLiteralMentions).mockRejectedValue(new Error('down'))
    await mountEditor('s1')
    await type('雨{{hero}}走')
    await useDirtyStore().saveAll()
    expect(vi.mocked(setManuscriptBody).mock.calls[0]![1]).toBe(encodeBody('雨{{hero}}走'))
  })

  it('does not write when the text is unchanged on blur', async () => {
    await mountEditor('s1')
    await textarea().trigger('focus')
    await flushPromises()
    await textarea().trigger('blur')
    await textarea().trigger('focusout')
    await flushPromises()
    expect(setManuscriptBody).not.toHaveBeenCalled()
    expect(useDirtyStore().isDirty).toBe(false)
  })

  it('stays dirty and reports a toast when a save fails', async () => {
    vi.mocked(setManuscriptBody).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    await textarea().trigger('focusout')
    await flushPromises()
    expect(useToastStore().current?.text).toBe('寫入失敗')
    expect(useDirtyStore().isDirty).toBe(true)
    expect(wrapper!.emitted('saved')).toBeUndefined()
  })

  it('writes the body first and then replaces the mention rows', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    await textarea().trigger('focusout')
    await flushPromises()
    expect(replaceMentions).toHaveBeenCalledWith('s1', [])
    expect(vi.mocked(setManuscriptBody).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(replaceMentions).mock.invocationCallOrder[0],
    )
  })
})

describe('SceneEditor save payload', () => {
  it('counts a mention as its displayed text and writes one row per token with its position', async () => {
    await mountEditor('mentions')
    vi.advanceTimersByTime(200)
    await flushPromises()
    reportStored(`${encodeBodyText()}！`)
    vi.advanceTimersByTime(800)
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledWith('mentions', encodeBody(`雨${T('e:e1')}走${T('a:e1:v1')}！`), 6, 7, DEFAULT_SETTINGS)
    expect(replaceMentions).toHaveBeenCalledWith('mentions', [
      { entryId: 'e1', aliasId: null, position: 1 },
      { entryId: 'e1', aliasId: 'v1', position: 8 },
    ])
  })

  it('replaces every row on each save, so a removed mention leaves no row behind', async () => {
    await mountEditor('mentions')
    vi.advanceTimersByTime(200)
    await flushPromises()
    reportStored('雨走')
    await textarea().trigger('focusout')
    await flushPromises()
    expect(replaceMentions).toHaveBeenLastCalledWith('mentions', [])
  })

  it('keeps the alias value as the row alias and the holder as the entry', async () => {
    await mountEditor('s1')
    reportStored(`${T('a:holder9:val7')}`)
    await textarea().trigger('focusout')
    await flushPromises()
    expect(replaceMentions).toHaveBeenLastCalledWith('s1', [{ entryId: 'holder9', aliasId: 'val7', position: 0 }])
  })
})

/** The stored text the field holds for the mentions scene. */
function encodeBodyText(): string {
  return `雨${T('e:e1')}走${T('a:e1:v1')}`
}

describe('SceneEditor unsaved guard', () => {
  it('saves the edit when the guard is answered with save', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    const dirty = useDirtyStore()
    const answered = dirty.confirmDiscard()
    dirty.answer('save')
    await expect(answered).resolves.toBe(true)
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，倉庫'), 6, 7, DEFAULT_SETTINGS)
  })

  it('discards a focused edit for good: a later blur does not write it back', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    const dirty = useDirtyStore()
    const answered = dirty.confirmDiscard()
    dirty.answer('discard')
    await expect(answered).resolves.toBe(true)
    await flushPromises()
    expect(textarea().element.value).toBe('雨從黃昏')
    await textarea().trigger('blur')
    await textarea().trigger('focusout')
    vi.advanceTimersByTime(2000)
    await flushPromises()
    expect(setManuscriptBody).not.toHaveBeenCalled()
    expect(dirty.isDirty).toBe(false)
  })

  it('restores the saved text when the guard is answered with discard', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    const dirty = useDirtyStore()
    const answered = dirty.confirmDiscard()
    dirty.answer('discard')
    await expect(answered).resolves.toBe(true)
    await flushPromises()
    expect(textarea().element.value).toBe('雨從黃昏')
    expect(setManuscriptBody).not.toHaveBeenCalled()
  })

  it('cancels the guard without writing when a save fails', async () => {
    vi.mocked(setManuscriptBody).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    const dirty = useDirtyStore()
    const answered = dirty.confirmDiscard()
    dirty.answer('save')
    await expect(answered).resolves.toBe(false)
  })
})

describe('SceneEditor scene switch', () => {
  it('saves the previous scene before loading the next one', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    await wrapper!.setProps({ sceneId: 's2' })
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledTimes(1)
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，倉庫'), 6, 7, DEFAULT_SETTINGS)
    expect(textarea().element.value).toBe('')
  })

  it('keeps a focused edit in the scene it was typed in, and writes nothing into the next scene', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    await wrapper!.setProps({ sceneId: 's2' })
    await flushPromises()
    await textarea().trigger('blur')
    await textarea().trigger('focusout')
    vi.advanceTimersByTime(2000)
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledTimes(1)
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，倉庫'), 6, 7, DEFAULT_SETTINGS)
    expect(textarea().element.value).toBe('')
  })

  it('saves the new scene with the legacy text upgraded to the current format', async () => {
    await mountEditor('legacy')
    await type('舊格式，改')
    await textarea().trigger('focusout')
    await flushPromises()
    expect(lastSave()).toEqual(['legacy', encodeBody('舊格式，改'), 4, 5, DEFAULT_SETTINGS])
    expect(lastSave()![1]).toBe('{"v":1,"text":"舊格式，改"}')
  })
})

describe('SceneEditor autosave setting', () => {
  async function mountWith(autosave: Autosave, sceneId = 's1') {
    await mountEditor(sceneId)
    useSettingsStore().autosave = autosave
  }

  it('stores every so many seconds, counted from the first change', async () => {
    await mountWith(5)
    await type('一')
    vi.advanceTimersByTime(3000)
    await type('一二')
    expect(setManuscriptBody).not.toHaveBeenCalled()
    vi.advanceTimersByTime(2100)
    await flushPromises()
    expect(lastSave()?.[1]).toBe(encodeBody('一二'))
    expect(useDirtyStore().isDirty).toBe(false)
  })

  it('never stores by itself when off: not after a pause, on blur or on the way out', async () => {
    await mountWith('off')
    await type('沒存的字')
    vi.advanceTimersByTime(120_000)
    await textarea().trigger('blur')
    await textarea().trigger('focusout')
    await flushPromises()
    expect(useDirtyStore().isDirty).toBe(true)
    wrapper!.unmount()
    wrapper = null
    await flushPromises()
    expect(setManuscriptBody).not.toHaveBeenCalled()
  })

  it('stores on demand when off', async () => {
    await mountWith('off')
    await type('存起來')
    await useDirtyStore().saveAll()
    expect(lastSave()?.[1]).toBe(encodeBody('存起來'))
    expect(useDirtyStore().isDirty).toBe(false)
  })

  it('hands text that is not stored to the next editor of the same scene, still marked as not saved', async () => {
    await mountWith('off')
    await type('接著寫')
    await (wrapper!.vm as unknown as { settle: () => Promise<void> }).settle()
    wrapper!.unmount()
    await mountEditor('s1')
    expect(textarea().element.value).toBe('接著寫')
    expect(useDirtyStore().isDirty).toBe(true)
    expect(setManuscriptBody).not.toHaveBeenCalled()
    wrapper!.unmount()
    await mountEditor('s1')
    expect(textarea().element.value).toBe('雨從黃昏')
  })
})
