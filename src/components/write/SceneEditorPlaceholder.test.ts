import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getManuscriptTree, setManuscriptBody, type ManuscriptNode } from '@/api/manuscript'
import { useDirtyStore } from '@/stores/dirty'
import { useToastStore } from '@/stores/toast'
import { encodeBody } from '@/utils/manuscriptText'
import SceneEditorPlaceholder from './SceneEditorPlaceholder.vue'

vi.mock('@/api/manuscript')
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }),
}))

const tree: ManuscriptNode[] = [
  { id: 's1', parentId: 'c1', kind: 'scene', title: '場景 1.1', bodyJson: encodeBody('雨從黃昏'), wordCount: 4, wordCountAll: 4, sort: 0 },
  { id: 's2', parentId: 'c1', kind: 'scene', title: '場景 1.2', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
]

let wrapper: VueWrapper | null = null

async function mountEditor(sceneId = 's1') {
  const pinia = createPinia()
  setActivePinia(pinia)
  wrapper = mount(SceneEditorPlaceholder, {
    props: { sceneId },
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

function textarea() {
  return wrapper!.find<HTMLTextAreaElement>('textarea')
}

async function type(value: string) {
  await textarea().setValue(value)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.mocked(getManuscriptTree).mockResolvedValue(tree)
  vi.mocked(setManuscriptBody).mockResolvedValue(undefined)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('SceneEditorPlaceholder load', () => {
  it('loads the scene body into a labelled textarea', async () => {
    await mountEditor('s1')
    expect(getManuscriptTree).toHaveBeenCalledTimes(1)
    expect(textarea().element.value).toBe('雨從黃昏')
    expect(textarea().attributes('aria-label')).toBe('場景內容 Scene text')
    expect(textarea().element.disabled).toBe(false)
  })

  it('reads an empty body for a scene without content', async () => {
    await mountEditor('s2')
    expect(textarea().element.value).toBe('')
  })

  it('reports a load failure as a toast and keeps the textarea disabled', async () => {
    vi.mocked(getManuscriptTree).mockRejectedValue({ code: 'sqlite', message: '讀取失敗' })
    await mountEditor('s1')
    expect(useToastStore().current?.text).toBe('讀取失敗')
    expect(textarea().element.disabled).toBe(true)
  })
})

describe('SceneEditorPlaceholder autosave', () => {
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
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，倉庫'), 6, 7)
    expect(useDirtyStore().isDirty).toBe(false)
    expect(wrapper!.emitted('saved')).toHaveLength(1)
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
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從'), 2, 2)
  })

  it('saves at once on blur and does not save again when the timer fires', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，')
    await textarea().trigger('blur')
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，'), 4, 5)
    vi.advanceTimersByTime(2000)
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledTimes(1)
  })

  it('does not write when the text is unchanged on blur', async () => {
    await mountEditor('s1')
    await textarea().trigger('blur')
    await flushPromises()
    expect(setManuscriptBody).not.toHaveBeenCalled()
    expect(useDirtyStore().isDirty).toBe(false)
  })

  it('stays dirty and reports a toast when a save fails', async () => {
    vi.mocked(setManuscriptBody).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    await textarea().trigger('blur')
    await flushPromises()
    expect(useToastStore().current?.text).toBe('寫入失敗')
    expect(useDirtyStore().isDirty).toBe(true)
    expect(wrapper!.emitted('saved')).toBeUndefined()
  })
})

describe('SceneEditorPlaceholder unsaved guard', () => {
  it('saves the edit when the guard is answered with save', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    const dirty = useDirtyStore()
    const answered = dirty.confirmDiscard()
    dirty.answer('save')
    await expect(answered).resolves.toBe(true)
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，倉庫'), 6, 7)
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

describe('SceneEditorPlaceholder scene switch', () => {
  it('saves the previous scene before loading the next one', async () => {
    await mountEditor('s1')
    await type('雨從黃昏，倉庫')
    await wrapper!.setProps({ sceneId: 's2' })
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledTimes(1)
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨從黃昏，倉庫'), 6, 7)
    expect(textarea().element.value).toBe('')
  })
})
