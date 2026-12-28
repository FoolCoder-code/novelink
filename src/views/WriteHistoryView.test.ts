import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import { getManuscriptTree, type ManuscriptNode } from '@/api/manuscript'
import { resolveMentionIds } from '@/api/mention'
import { createSnapshot, deleteSnapshot, getSnapshot, listSnapshots, restoreSnapshot, type SnapshotSummary } from '@/api/snapshots'
import SnapshotCompare from '@/components/snapshots/SnapshotCompare.vue'
import SnapshotList from '@/components/snapshots/SnapshotList.vue'
import { useConfirmStore } from '@/stores/confirm'
import { useSnapshotSettingsStore } from '@/stores/snapshotSettings'
import { useToastStore } from '@/stores/toast'
import { formatToken } from '@/db/mentionToken'
import { encodeBody } from '@/utils/manuscriptText'
import WriteHistoryView from './WriteHistoryView.vue'

vi.mock('@/api/manuscript')
vi.mock('@/api/mention')
vi.mock('@/api/snapshots')

const tree: ManuscriptNode[] = [
  { id: 's1', parentId: null, kind: 'scene', title: '場景 1.1', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
]

// Newest first, as the API returns them.
const rows: SnapshotSummary[] = [
  { id: 'snap-3', sceneId: 's1', createdAt: new Date(2026, 9, 18, 21, 40).getTime(), wordCount: 120, wordCountDelta: 42, merged: true, manual: false },
  { id: 'snap-2', sceneId: 's1', createdAt: new Date(2026, 9, 18, 20, 15).getTime(), wordCount: 78, wordCountDelta: 36, merged: false, manual: true },
  { id: 'snap-1', sceneId: 's1', createdAt: new Date(2026, 9, 17, 9, 30).getTime(), wordCount: 42, wordCountDelta: 42, merged: false, manual: false },
]

const bodies: Record<string, string> = {
  'snap-1': encodeBody('舊的開頭'),
  'snap-2': encodeBody('舊的開頭，新增一句'),
  'snap-3': encodeBody(`新的開頭，提及${formatToken({ kind: 'entry', entryId: 'ent1' })}`),
}

let wrapper: VueWrapper | null = null
let router: Router

async function mountAt(path = '/write/s1/history') {
  const pinia = createPinia()
  setActivePinia(pinia)
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/write/:sceneId/history', component: WriteHistoryView },
      { path: '/write/:sceneId', component: { render: () => h('p') } },
      { path: '/settings/global', component: { render: () => h('p') } },
    ],
  })
  await router.push(path)
  await router.isReady()
  wrapper = mount({ render: () => h(RouterView) }, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flushPromises()
}

function button(text: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.trim().startsWith(text),
  )
  return found!
}

function list() {
  return wrapper!.findComponent(SnapshotList)
}

beforeEach(() => {
  vi.mocked(getManuscriptTree).mockResolvedValue(tree)
  vi.mocked(listSnapshots).mockResolvedValue(rows)
  vi.mocked(getSnapshot).mockImplementation(async (id) => ({
    id,
    createdAt: 0,
    body: bodies[id]!,
    wordCount: 0,
    merged: false,
    manual: false,
  }))
  vi.mocked(resolveMentionIds).mockImplementation(async (refs) =>
    refs.map((ref) => ({ status: 'ok', displayText: '林小安', handle: '', name: '', typeId: '', entryId: ref.entryId }) as never),
  )
  vi.mocked(createSnapshot).mockResolvedValue('snap-4')
  vi.mocked(restoreSnapshot).mockResolvedValue('')
  vi.mocked(deleteSnapshot).mockResolvedValue()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('WriteHistoryView', () => {
  it('shows the scene title, the newest snapshot first and the count', async () => {
    await mountAt()
    expect(document.querySelector('h1')?.textContent).toBe('場景 1.1')
    expect(list().props('items').map((item: SnapshotSummary) => item.id)).toEqual(['snap-3', 'snap-2', 'snap-1'])
    expect(document.querySelector('.nl-tree__count')?.textContent).toBe('3')
    expect(listSnapshots).toHaveBeenCalledWith('s1')
  })

  it('selects the newest and shows its text, with the name of what it mentions', async () => {
    await mountAt()
    expect(list().props('selectedId')).toBe('snap-3')
    expect(document.querySelector('.nl-history__which')?.textContent).toContain('2026/10/18 21:40')
    await new Promise((resolve) => setTimeout(resolve, 250))
    await flushPromises()
    expect(document.querySelector('.nl-preview')?.textContent).toContain('新的開頭，提及林小安')
    expect(wrapper!.findComponent(SnapshotCompare).exists()).toBe(false)
  })

  it('shows the text of the row that is picked, and names it on the button', async () => {
    await mountAt()
    list().vm.$emit('select', 'snap-1')
    await flushPromises()
    expect(document.querySelector('.nl-preview')?.textContent).toContain('舊的開頭')
    expect(button('還原到').textContent).toContain('還原到 2026/10/17 09:30')
  })

  async function compare(against?: string) {
    button('比較').click()
    await flushPromises()
    if (against) await wrapper!.find('.nl-history__against select').setValue(against)
    await flushPromises()
    return wrapper!.findComponent(SnapshotCompare)
  }

  it('compares with the one before, and the older is always on the left', async () => {
    await mountAt()
    list().vm.$emit('select', 'snap-2')
    let sides = await compare()
    expect([sides.props('older'), sides.props('newer')]).toEqual(['舊的開頭', '舊的開頭，新增一句'])
    sides = await compare('snap-3')
    expect(sides.props('older')).toBe('舊的開頭，新增一句')
    expect(sides.props('newerLabel')).toBe('2026/10/18 21:40')
  })

  it('compares with the text as it is now', async () => {
    vi.mocked(getManuscriptTree).mockResolvedValue([{ ...tree[0]!, bodyJson: encodeBody('現在的文字') }])
    await mountAt()
    const sides = await compare('current')
    expect(sides.props('newer')).toBe('現在的文字')
    expect(sides.props('newerLabel')).toBe('目前內容 Current text')
  })

  it('says so when nothing comes before the oldest one', async () => {
    await mountAt()
    list().vm.$emit('select', 'snap-1')
    await flushPromises()
    expect((await compare()).exists()).toBe(false)
    expect(document.body.textContent).toContain('這是最早的一份')
  })

  it('creates a snapshot with the settings, reloads and selects the new one', async () => {
    await mountAt()
    vi.mocked(listSnapshots).mockResolvedValue([{ ...rows[0]!, id: 'snap-4' }, ...rows])
    button('建立快照').click()
    await flushPromises()
    expect(createSnapshot).toHaveBeenCalledWith('s1', { mergeWindowMinutes: 30, retention: 200 })
    expect(listSnapshots).toHaveBeenCalledTimes(2)
    expect(list().props('selectedId')).toBe('snap-4')
  })

  it('asks in a dialog that names the snapshot, then restores that one', async () => {
    await mountAt()
    list().vm.$emit('select', 'snap-2')
    await flushPromises()
    button('還原到').click()
    const confirm = useConfirmStore()
    expect(confirm.request?.title).toContain('還原到 2026/10/18 20:15')
    expect(restoreSnapshot).not.toHaveBeenCalled()
    confirm.answer(true)
    await flushPromises()
    expect(restoreSnapshot).toHaveBeenCalledWith('snap-2', { mergeWindowMinutes: 30, retention: 200 })
    expect(listSnapshots).toHaveBeenCalledTimes(2)
    expect(useToastStore().current?.kind).toBe('success')
  })

  it('deletes the selected snapshot after the dialog and goes on to the next older one', async () => {
    await mountAt()
    list().vm.$emit('select', 'snap-2')
    await flushPromises()
    vi.mocked(listSnapshots).mockResolvedValue([rows[0]!, rows[2]!])
    document.querySelector<HTMLButtonElement>('.nl-history__delete')!.click()
    const confirm = useConfirmStore()
    expect(confirm.request).toMatchObject({ danger: true })
    confirm.answer(true)
    await flushPromises()
    expect(deleteSnapshot).toHaveBeenCalledWith('snap-2')
    expect(list().props('selectedId')).toBe('snap-1')
  })

  it('does nothing when either dialog is cancelled', async () => {
    await mountAt()
    button('還原到').click()
    useConfirmStore().answer(false)
    document.querySelector<HTMLButtonElement>('.nl-history__delete')!.click()
    useConfirmStore().answer(false)
    await flushPromises()
    expect(restoreSnapshot).not.toHaveBeenCalled()
    expect(deleteSnapshot).not.toHaveBeenCalled()
  })

  it('shows an error through the status message when restore fails', async () => {
    vi.mocked(restoreSnapshot).mockRejectedValue(new Error('還原失敗'))
    await mountAt()
    button('還原到').click()
    useConfirmStore().answer(true)
    await flushPromises()
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('shows the empty state with the only primary button and nothing to restore', async () => {
    vi.mocked(listSnapshots).mockResolvedValue([])
    await mountAt()
    expect(document.querySelector('.snap-empty, .nl-help')?.textContent).toContain('尚無快照')
    expect(document.querySelectorAll('.nl-btn--primary')).toHaveLength(1)
    expect(button('還原到')).toBeUndefined()
    expect(wrapper!.findComponent(SnapshotCompare).exists()).toBe(false)
  })

  it('shows the list error through the status message', async () => {
    vi.mocked(listSnapshots).mockRejectedValue(new Error('讀取失敗'))
    await mountAt()
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('puts the settings tooltip before the primary button, with the same gap as the other controls', async () => {
    await mountAt()
    const info = document.querySelector('.info-tip')!
    const primary = button('建立快照')
    expect(info.nextElementSibling).toBe(primary)
    expect(info.querySelector('button')?.getAttribute('aria-label')).toBe('版本歷程設定 Version history settings')
  })

  it('shows the two settings in the tooltip and links to the editor tab of global settings', async () => {
    await mountAt()
    const settings = useSnapshotSettingsStore()
    const tooltip = document.querySelector('[role="tooltip"]')!
    expect(tooltip.textContent).toContain(`最大合併時間範圍：${settings.mergeWindowMinutes} 分鐘`)
    expect(tooltip.textContent).toContain(`每個場景保留份數：${settings.retention}`)
    expect(tooltip.querySelector('a')?.getAttribute('href')).toBe('/settings/global?tab=history')
  })

  it('links back to the scene', async () => {
    await mountAt()
    expect(document.querySelector('.nl-history__back')?.getAttribute('href')).toBe('/write/s1')
  })
})
