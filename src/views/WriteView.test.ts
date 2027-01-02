import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getProjectGeneral, PROJECT_GENERAL_EMPTY } from '@/api/projectGeneral'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import {
  createManuscriptNode,
  deleteManuscriptNode,
  getManuscriptBookWordCount,
  getManuscriptTree,
  getManuscriptWordCounts,
  moveManuscriptNode,
  renameManuscriptNode,
  setManuscriptBody,
  type ManuscriptNode,
} from '@/api/manuscript'
import ChapterTree from '@/components/write/ChapterTree.vue'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { usePageStatusStore } from '@/stores/pageStatus'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useInspectorStore } from '@/stores/inspector'
import { useToastStore } from '@/stores/toast'
import { encodeBody } from '@/utils/manuscriptText'
import WriteView from './WriteView.vue'

vi.mock('@/api/manuscript')
vi.mock('@/api/projectGeneral', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/api/projectGeneral')>()), getProjectGeneral: vi.fn() }))
vi.mock('@/components/write/aside/SceneAside.vue', () => ({ default: { name: 'SceneAside', render: () => null } }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }),
}))

// 第一卷 > 第 1 章 > 場景 1.1, 場景 1.2; 第 2 章 at the root
const tree: ManuscriptNode[] = [
  { id: 'v1', parentId: null, kind: 'volume', title: '第一卷', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 'c1', parentId: 'v1', kind: 'chapter', title: '第 1 章', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 's1', parentId: 'c1', kind: 'scene', title: '場景 1.1', bodyJson: encodeBody('雨從黃昏'), wordCount: 4860, wordCountAll: 4860, sort: 0 },
  { id: 's2', parentId: 'c1', kind: 'scene', title: '場景 1.2', bodyJson: null, wordCount: 7620, wordCountAll: 7620, sort: 1 },
  { id: 'c2', parentId: null, kind: 'chapter', title: '第 2 章', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
]
const counts = { v1: 38210, c1: 12480, s1: 4860, s2: 7620, c2: 0 }

let wrapper: VueWrapper | null = null
let router: Router

async function mountAt(path: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/write/:sceneId?', component: WriteView },
      { path: '/write/:sceneId/history', component: { render: () => h('p') } },
      { path: '/elsewhere', component: { render: () => h('p') } },
    ],
  })
  await router.push(path)
  await router.isReady()
  wrapper = mount({ render: () => h(RouterView) }, {
    global: { plugins: [pinia, router] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

/** The version history entry button of the open scene. */
function historyButton(): HTMLButtonElement {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((item) =>
    item.textContent?.trim().startsWith('版本歷程'),
  )!
}

/** The segment control button whose label starts with this text. */
function segment(name: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>('.nl-seg__item')).find(
    (item) => item.textContent?.trim().startsWith(name),
  )
  return found!
}

function bodyText(): string {
  return document.body.textContent ?? ''
}

function menuItemIds(): string[] {
  return Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'))
    .filter((el) => el.getAttribute('aria-disabled') !== 'true')
    .map((el) => el.dataset.id!)
}

beforeEach(() => {
  document.body.innerHTML = '<aside id="shell-sidebar"></aside><aside id="shell-inspector"></aside>'
  vi.mocked(getProjectGeneral).mockResolvedValue({ ...PROJECT_GENERAL_EMPTY })
  vi.mocked(getManuscriptTree).mockResolvedValue(tree)
  vi.mocked(getManuscriptWordCounts).mockResolvedValue(
    Object.fromEntries(Object.entries(counts).map(([id, n]) => [id, { words: n, all: n }])),
  )
  vi.mocked(getManuscriptBookWordCount).mockResolvedValue({ words: 38210, all: 38210 })
  vi.mocked(setManuscriptBody).mockResolvedValue(undefined)
  vi.mocked(createManuscriptNode).mockResolvedValue({
    id: 'new1',
    parentId: null,
    kind: 'chapter',
    title: '未命名章節',
    bodyJson: null,
    wordCount: 0, wordCountAll: 0,
    sort: 2,
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

describe('WriteView empty states', () => {
  beforeEach(() => {
    vi.mocked(getManuscriptTree).mockResolvedValue([])
    vi.mocked(getManuscriptWordCounts).mockResolvedValue({})
    vi.mocked(getManuscriptBookWordCount).mockResolvedValue({ words: 0, all: 0 })
  })

  it('shows the first-scene empty state with one primary action and no import or right-panel action', async () => {
    await mountAt('/write')
    expect(bodyText()).toContain('從第一個場景開始')
    expect(bodyText()).toContain('還沒有章節')
    expect(bodyText()).toContain('新增第一章')
    expect(document.querySelectorAll('.nl-btn--primary')).toHaveLength(1)
    const buttonTexts = Array.from(document.querySelectorAll('button')).map((b) => b.textContent ?? '')
    expect(buttonTexts.some((t) => t.includes('匯入') || t.includes('Import'))).toBe(false)
    expect(bodyText()).not.toContain('新增第一個條目')
  })

  it('opens the creation menu from the primary action and creates a root chapter from it', async () => {
    await mountAt('/write')
    document.querySelector<HTMLButtonElement>('.nl-write .nl-btn--primary')!.click()
    await flushPromises()
    expect(menuItemIds()).toEqual(['newVolume', 'newChapter'])
    document.querySelector<HTMLButtonElement>('[data-id="newChapter"]')!.click()
    await flushPromises()
    expect(createManuscriptNode).toHaveBeenCalledWith(null, 'chapter', expect.stringContaining('未命名章節'))
  })

  it('creates a root volume from the left panel menu', async () => {
    await mountAt('/write')
    const addFirst = Array.from(document.querySelectorAll<HTMLButtonElement>('.nl-chapters__empty button'))[0]!
    addFirst.click()
    await flushPromises()
    document.querySelector<HTMLButtonElement>('[data-id="newVolume"]')!.click()
    await flushPromises()
    expect(createManuscriptNode).toHaveBeenCalledWith(null, 'volume', expect.stringContaining('未命名卷'))
  })
})

describe('WriteView page shell', () => {
  it('opens a scene with its breadcrumb, the edit segment and the word counts', async () => {
    await mountAt('/write/s1')
    const crumbs = document.querySelector('.nl-write__crumbs')!.textContent ?? ''
    expect(crumbs.indexOf('第一卷')).toBeLessThan(crumbs.indexOf('第 1 章'))
    expect(crumbs.indexOf('第 1 章')).toBeLessThan(crumbs.indexOf('場景 1.1'))
    expect(document.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('雨從黃昏')
    const bar = document.querySelector('.nl-wordbar')!.textContent ?? ''
    expect(bar).toContain('12,480')
    expect(bar).not.toContain('38,210')
    expect(document.querySelector('.nl-chapters__total')!.textContent).toContain('38,210')
    expect(bar).not.toContain('4,860')
    expect(bar).not.toContain('今日')
  })

  it('renders two enabled segments and checks edit when the mode is absent', async () => {
    await mountAt('/write/s1')
    const segments = Array.from(document.querySelectorAll<HTMLButtonElement>('.nl-seg__item'))
    expect(segments).toHaveLength(2)
    expect(segments.map((segment) => segment.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    expect(segments.some((segment) => segment.disabled)).toBe(false)
    expect(document.body.textContent).not.toContain('Coming soon')
  })

  it('reads the mode from the query and shows the preview', async () => {
    await mountAt('/write/s1?mode=preview')
    const checked = document.querySelector('.nl-seg__item[aria-checked="true"]')
    expect(checked?.textContent?.trim().startsWith('預覽')).toBe(true)
    expect(document.querySelector('.nl-preview')).not.toBeNull()
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('switches to preview through the query and keeps the open scene', async () => {
    await mountAt('/write/s1')
    segment('預覽').click()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/write/s1')
    expect(router.currentRoute.value.query.mode).toBe('preview')
    expect(document.querySelector('.nl-preview__title')?.textContent).toBe('場景 1.1')
  })

  it('goes into focus mode from the island at the foot', async () => {
    await mountAt('/write/s1')
    document.querySelector<HTMLButtonElement>('.nl-wordbar button[aria-label^="專注"]')!.click()
    await flushPromises()
    expect(router.currentRoute.value.query.mode).toBe('focus')
    expect(document.querySelector('.nl-focus')).not.toBeNull()
  })

  it('drops the mode query when returning to edit', async () => {
    await mountAt('/write/s1?mode=preview')
    segment('編輯').click()
    await flushPromises()
    expect(router.currentRoute.value.query.mode).toBeUndefined()
    expect(document.querySelector('textarea')).not.toBeNull()
  })

  it('writes the pending edit before switching from edit to preview', async () => {
    await mountAt('/write/s1')
    const field = document.querySelector<HTMLTextAreaElement>('textarea')!
    field.dispatchEvent(new Event('focus'))
    await flushPromises()
    field.value = '新的文字'
    field.dispatchEvent(new Event('input'))
    await flushPromises()
    segment('預覽').click()
    await flushPromises()
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('新的文字'), expect.any(Number), expect.any(Number), { mergeWindowMinutes: 30, retention: 200 })
    expect(vi.mocked(setManuscriptBody).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(getManuscriptTree).mock.invocationCallOrder.at(-1)!,
    )
  })

  it('opens the version history of the open scene from the entry button', async () => {
    await mountAt('/write/s1')
    historyButton().click()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/write/s1/history')
  })

  it('writes the pending edit before opening the version history', async () => {
    await mountAt('/write/s1')
    const field = document.querySelector<HTMLTextAreaElement>('textarea')!
    field.dispatchEvent(new Event('focus'))
    await flushPromises()
    field.value = '新的文字'
    field.dispatchEvent(new Event('input'))
    await flushPromises()
    let pathWhenSaved = ''
    vi.mocked(setManuscriptBody).mockImplementationOnce(async () => {
      pathWhenSaved = router.currentRoute.value.path
    })
    historyButton().click()
    await flushPromises()
    expect(pathWhenSaved).toBe('/write/s1')
    expect(router.currentRoute.value.path).toBe('/write/s1/history')
  })

  it('keeps the preview mode when another scene opens', async () => {
    await mountAt('/write/s1?mode=preview')
    wrapper!.findComponent(ChapterTree).vm.$emit('select', 's2')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/write/s2')
    expect(router.currentRoute.value.query.mode).toBe('preview')
    expect(document.querySelector('.nl-preview__title')?.textContent).toBe('場景 1.2')
  })

  it('asks the user to pick a scene when the route names none', async () => {
    await mountAt('/write')
    expect(bodyText()).toContain('從左側選擇一個場景')
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('shows a toast when the tree cannot be loaded', async () => {
    vi.mocked(getManuscriptTree).mockRejectedValue({ code: 'sqlite', message: '讀取失敗' })
    await mountAt('/write/s1')
    expect(useToastStore().current?.text).toBe('讀取失敗')
  })
})

describe('WriteView tree actions', () => {
  it('creates a scene under a chapter and opens it', async () => {
    vi.mocked(createManuscriptNode).mockResolvedValue({
      id: 's3',
      parentId: 'c1',
      kind: 'scene',
      title: '未命名場景',
      bodyJson: null,
      wordCount: 0, wordCountAll: 0,
      sort: 2,
    })
    await mountAt('/write/s1')
    wrapper!.findComponent(ChapterTree).vm.$emit('create', 'c1', 'scene')
    await flushPromises()
    expect(createManuscriptNode).toHaveBeenCalledWith('c1', 'scene', expect.stringContaining('未命名場景'))
    expect(router.currentRoute.value.path).toBe('/write/s3')
  })

  it('renames a node through the tree', async () => {
    await mountAt('/write/s1')
    const loadsBefore = vi.mocked(getManuscriptTree).mock.calls.length
    wrapper!.findComponent(ChapterTree).vm.$emit('rename', 'c1', '新章')
    await flushPromises()
    expect(renameManuscriptNode).toHaveBeenCalledWith('c1', '新章')
    expect(getManuscriptTree).toHaveBeenCalledTimes(loadsBefore + 1)
  })

  it('deletes only after the confirm store resolves true', async () => {
    await mountAt('/write/s1')
    const confirm = useConfirmStore()
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const tree = wrapper!.findComponent(ChapterTree)
    const loadsBefore = vi.mocked(getManuscriptTree).mock.calls.length

    tree.vm.$emit('remove', 'c2')
    await flushPromises()
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(deleteManuscriptNode).not.toHaveBeenCalled()

    tree.vm.$emit('remove', 'c2')
    await flushPromises()
    expect(deleteManuscriptNode).toHaveBeenCalledWith('c2')
    expect(getManuscriptTree).toHaveBeenCalledTimes(loadsBefore + 1)
  })

  it('discards the open scene edits and leaves the scene when the open scene is deleted', async () => {
    await mountAt('/write/s1')
    vi.spyOn(useConfirmStore(), 'ask').mockResolvedValue(true)
    const discard = vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(true)
    wrapper!.findComponent(ChapterTree).vm.$emit('remove', 'c1')
    await flushPromises()
    expect(discard).toHaveBeenCalled()
    expect(deleteManuscriptNode).toHaveBeenCalledWith('c1')
    expect(router.currentRoute.value.path).toBe('/write')
  })

  it('keeps the open scene when the user cancels the unsaved check before deleting it', async () => {
    await mountAt('/write/s1')
    vi.spyOn(useConfirmStore(), 'ask').mockResolvedValue(true)
    vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(false)
    wrapper!.findComponent(ChapterTree).vm.$emit('remove', 'c1')
    await flushPromises()
    expect(deleteManuscriptNode).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/write/s1')
  })

  it('moves a node one place among its siblings and ignores moves past the ends', async () => {
    await mountAt('/write/s1')
    const tree = wrapper!.findComponent(ChapterTree)
    tree.vm.$emit('move', 'c2', -1)
    await flushPromises()
    expect(moveManuscriptNode).toHaveBeenCalledWith('c2', null, 0)

    tree.vm.$emit('move', 'v1', -1)
    tree.vm.$emit('move', 'c1', 1)
    await flushPromises()
    expect(moveManuscriptNode).toHaveBeenCalledTimes(1)
  })

  it('shows a toast when a create fails and creates nothing else', async () => {
    vi.mocked(createManuscriptNode).mockRejectedValue({ code: 'invalid', message: '標題不可為空' })
    await mountAt('/write/s1')
    wrapper!.findComponent(ChapterTree).vm.$emit('create', null, 'chapter')
    await flushPromises()
    expect(useToastStore().current?.text).toBe('標題不可為空')
  })
})

describe('WriteView context menu delete', () => {
  function rowOf(title: string): HTMLElement {
    return Array.from(document.querySelectorAll<HTMLElement>('[role="treeitem"]')).find(
      (el) => el.querySelector('.nl-item__name')?.textContent === title,
    )!
  }

  it('confirms, checks unsaved edits and deletes an open scene ancestor from the row menu', async () => {
    await mountAt('/write/s1')
    const ask = vi.spyOn(useConfirmStore(), 'ask').mockResolvedValue(true)
    const discard = vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(true)

    rowOf('第 1 章').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    await flushPromises()
    document.querySelector<HTMLButtonElement>('[data-id="delete"]')!.click()
    await flushPromises()

    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(discard).toHaveBeenCalled()
    expect(deleteManuscriptNode).toHaveBeenCalledWith('c1')
    expect(router.currentRoute.value.path).toBe('/write')
  })

  it('keeps the open scene when the confirm is cancelled from the row menu', async () => {
    await mountAt('/write/s1')
    vi.spyOn(useConfirmStore(), 'ask').mockResolvedValue(false)
    const discard = vi.spyOn(useDirtyStore(), 'confirmDiscard')

    rowOf('第 1 章').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    await flushPromises()
    document.querySelector<HTMLButtonElement>('[data-id="delete"]')!.click()
    await flushPromises()

    expect(discard).not.toHaveBeenCalled()
    expect(deleteManuscriptNode).not.toHaveBeenCalled()
    expect(router.currentRoute.value.path).toBe('/write/s1')
  })
})

describe('WriteView word bar and page status', () => {
  it('shows the live count of the open scene, with the punctuation figure beside it', async () => {
    await mountAt('/write/s1')
    const bar = document.querySelector('.nl-wordbar')!.textContent ?? ''
    expect(bar).toContain('4')
    expect(bar).not.toContain('4,860')
    expect(bar).toContain('12,480')
    expect(bar).toContain('含標點')
  })

  it('adds the marks of the saved scenes to the words of the chapter, or shows the letters when asked to', async () => {
    const mixed = [...tree]
    mixed[2] = { ...tree[2]!, bodyJson: encodeBody('他說 Hello world，走了。') }
    mixed[3] = { ...tree[3]!, bodyJson: encodeBody('「好」') }
    vi.mocked(getManuscriptTree).mockResolvedValue(mixed)
    vi.mocked(getManuscriptWordCounts).mockResolvedValue({ c1: { words: 7, all: 19 }, s1: { words: 6, all: 16 }, s2: { words: 1, all: 3 } })
    await mountAt('/write/s1?mode=preview')
    const figures = () => Array.from(document.querySelectorAll('.nl-wordbar__all')).map((el) => el.textContent!.replace(/\D/g, ''))
    expect(figures()).toEqual(['8', '11'])
    useSettingsStore().countLetters = true
    await flushPromises()
    expect(figures()).toEqual(['16', '19'])
  })

  it('updates the scene figure from the editor and keeps the chapter from the rollups', async () => {
    await mountAt('/write/s1')
    wrapper!.findComponent({ name: 'SceneEditor' }).vm.$emit('count', { withoutPunct: 9, withPunct: 30, marks: 2 })
    await flushPromises()
    const bar = document.querySelector('.nl-wordbar')!.textContent ?? ''
    expect(bar).toContain('9')
    expect(bar).toContain('11')
    expect(bar).toContain('12,480')
  })

  it('sets the page status to the chapter ordinal, the scene title and the live count', async () => {
    await mountAt('/write/s1')
    const status = usePageStatusStore()
    expect(status.items).toHaveLength(1)
    expect(status.items[0]).toContain('第 1 章')
    expect(status.items[0]).toContain('場景 1.1')
    expect(status.items[0]).toContain('4 字')
  })

  it('clears the page status when the page unmounts', async () => {
    await mountAt('/write/s1')
    expect(usePageStatusStore().items).toHaveLength(1)
    wrapper!.unmount()
    wrapper = null
    expect(usePageStatusStore().items).toEqual([])
  })

  it('clears the page status when no scene is open', async () => {
    await mountAt('/write/s1')
    await router.push('/write')
    await flushPromises()
    expect(usePageStatusStore().items).toEqual([])
  })
})

describe('WriteView unsaved guard', () => {
  it('stays on the open scene when the unsaved check is cancelled', async () => {
    await mountAt('/write/s1')
    vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(false)
    await router.push('/write/s2')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/write/s1')
  })

  it('moves to the next scene when the unsaved check passes', async () => {
    await mountAt('/write/s1')
    vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(true)
    await router.push('/write/s2')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/write/s2')
    expect(document.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('')
  })
})

describe('WriteView without scenes', () => {
  const lone: ManuscriptNode[] = [
    { ...tree[0]! },
    { ...tree[1]! },
    { ...tree[2]!, title: '第 1 章' },
    { ...tree[4]! },
  ]
  const rowTexts = () => Array.from(document.querySelectorAll('[role="treeitem"] .nl-item__name')).map((el) => el.textContent)
  const row = (title: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="treeitem"]')).find((el) => el.textContent?.includes(title))!

  beforeEach(() => {
    vi.mocked(getProjectGeneral).mockResolvedValue({ ...PROJECT_GENERAL_EMPTY, useScenes: false })
    vi.mocked(getManuscriptTree).mockResolvedValue(lone)
  })

  it('lists chapters only and opens the text of one under the name of the chapter', async () => {
    await mountAt('/write')
    expect(rowTexts()).toEqual(['第一卷', '第 1 章', '第 2 章'])
    row('第 1 章').click()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/write/s1')
    expect(row('第 1 章').getAttribute('aria-selected')).toBe('true')
    expect(document.querySelector('.nl-write__crumbs')!.textContent).toMatch(/第一卷\s*\/\s*第 1 章\s*$/)
    expect(document.querySelector('.nl-wordbar')!.textContent).not.toContain('本場景')
    expect(document.querySelector('.nl-wordbar')!.textContent).toContain('本章')
  })

  it('does so for any project when the interface level asks for it', async () => {
    vi.mocked(getProjectGeneral).mockResolvedValue(PROJECT_GENERAL_EMPTY)
    await mountAt('/write')
    expect(rowTexts()).toHaveLength(4)
    useSettingsStore().interfaceLevel = 'simple'
    await flushPromises()
    expect(rowTexts()).toEqual(['第一卷', '第 1 章', '第 2 章'])
  })

  it('makes a place for the text of a chapter that has none yet', async () => {
    vi.mocked(createManuscriptNode).mockResolvedValue({ ...tree[2]!, id: 's9', parentId: 'c2' })
    await mountAt('/write')
    vi.mocked(getManuscriptTree).mockResolvedValue([...lone, { ...tree[2]!, id: 's9', parentId: 'c2', title: '第 2 章' }])
    row('第 2 章').click()
    await flushPromises()
    expect(createManuscriptNode).toHaveBeenCalledWith('c2', 'scene', '第 2 章')
    expect(router.currentRoute.value.path).toBe('/write/s9')
  })

  it('still lists the scenes of a chapter that has several', async () => {
    vi.mocked(getManuscriptTree).mockResolvedValue(tree)
    await mountAt('/write')
    expect(rowTexts()).toEqual(['第一卷', '第 1 章', '場景 1.1', '場景 1.2', '第 2 章'])
  })

  it('renames the text with its chapter', async () => {
    await mountAt('/write/s1')
    wrapper!.findComponent({ name: 'ChapterTree' }).vm.$emit('rename', 'c1', '夜航')
    await flushPromises()
    expect(vi.mocked(renameManuscriptNode).mock.calls).toEqual([['c1', '夜航'], ['s1', '夜航']])
  })
})

it('comes back to the scene that was open last in this project, while it is there', async () => {
  const open = async () => {
    await mountAt('/elsewhere')
    useSessionStore().info = { kind: 'project', path: '/p', id: 'p-last', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  }
  await open()
  await router.push('/write/s1')
  await flushPromises()
  await router.push('/elsewhere')
  await router.push('/write')
  await flushPromises()
  expect(router.currentRoute.value.path).toBe('/write/s1')
  await router.push('/elsewhere')
  vi.mocked(getManuscriptTree).mockResolvedValue(tree.filter((node) => node.id !== 's1'))
  await router.push('/write')
  await flushPromises()
  expect(router.currentRoute.value.path).toBe('/write')
})

describe('WriteView narrow header', () => {
  const sfc = readFileSync(resolve(process.cwd(), 'src/views/WriteView.vue'), 'utf8')

  it('gives the breadcrumb a row of its own when the writing column is narrow', () => {
    expect(sfc).toMatch(/\.nl-write \{[^}]*container-type:\s*inline-size/)
    expect(sfc).toMatch(/@container \(max-width: \d+px\) \{[^@]*\.nl-write__head \{[^}]*flex-wrap:\s*wrap/)
    expect(sfc).toMatch(/@container \(max-width: \d+px\) \{[^@]*\.nl-write__crumbs \{[^}]*flex:\s*1 1 100%/)
  })

  it('shortens the outer crumbs before the open scene', () => {
    expect(sfc).toMatch(/\.nl-write__crumbs li:last-child \{[^}]*flex-shrink:\s*0/)
  })
})

describe('WriteView one pane', () => {
  const openButton = () => document.querySelector<HTMLButtonElement>('.nl-write__aside-open')
  const backButton = () => document.querySelector<HTMLButtonElement>('#shell-inspector .nl-write__aside-back')

  it('shows the way to the right panel and back only when just one of them fits', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/views/WriteView.vue'), 'utf8')
    const narrow = source.slice(source.indexOf('@container shell (max-width: 948px)'))
    expect(narrow).toMatch(/\.nl-write__aside-open,\s*\.nl-write__aside-back \{[^}]*display:\s*inline-flex/)
  })

  it('opens the right panel from the header, and goes back to the text from the panel', async () => {
    await mountAt('/write/s1')
    const inspector = useInspectorStore()
    openButton()!.click()
    await flushPromises()
    expect(inspector.pane).toBe('inspector')
    expect(document.activeElement).toBe(backButton())
    expect(backButton()!.textContent).toContain('返回')
    expect(backButton()!.textContent).not.toContain('正文')
    backButton()!.click()
    await flushPromises()
    expect(inspector.pane).toBe('main')
    expect(document.activeElement).toBe(document.querySelector('textarea'))
  })

  it('goes back to the text when another scene opens, and when the page closes', async () => {
    await mountAt('/write/s1')
    const inspector = useInspectorStore()
    openButton()!.click()
    await router.push('/write/s2')
    await flushPromises()
    expect(inspector.pane).toBe('main')
    openButton()!.click()
    await router.push('/elsewhere')
    await flushPromises()
    expect(inspector.pane).toBe('main')
  })

  it('goes back to the text when the window widens so both fit again', async () => {
    const listeners: ((event: { matches: boolean }) => void)[] = []
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: (_: string, fn: (event: { matches: boolean }) => void) => listeners.push(fn), removeEventListener: () => {} }))
    await mountAt('/write/s1')
    const inspector = useInspectorStore()
    openButton()!.click()
    await flushPromises()
    listeners.forEach((fn) => fn({ matches: false }))
    await flushPromises()
    expect(inspector.pane).toBe('main')
    vi.unstubAllGlobals()
  })

  it('goes back to the text when focus mode starts', async () => {
    await mountAt('/write/s1')
    const inspector = useInspectorStore()
    openButton()!.click()
    await router.push('/write/s1?mode=focus')
    await flushPromises()
    expect(inspector.pane).toBe('main')
  })

  it('offers no way to the right panel while the writing panel is turned off', async () => {
    await mountAt('/write/s1')
    useSettingsStore().writeAsideHidden = true
    await flushPromises()
    expect(openButton()).toBeNull()
  })
})
