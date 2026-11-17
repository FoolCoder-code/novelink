import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import { getManuscriptTree, type ManuscriptNode } from '@/api/manuscript'
import { resolveMentionIds } from '@/api/mention'
import { createSnapshot, getSnapshot, listSnapshots, restoreSnapshot, type SnapshotSummary } from '@/api/snapshots'
import SnapshotCompare from '@/components/snapshots/SnapshotCompare.vue'
import SnapshotList from '@/components/snapshots/SnapshotList.vue'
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
    expect(document.querySelector('.nl-history__count')?.textContent).toBe('3')
    expect(listSnapshots).toHaveBeenCalledWith('s1')
  })

  it('picks the newest and the one before it by default, and selects the newest', async () => {
    await mountAt()
    expect(list().props('picked')).toEqual(['snap-2', 'snap-3'])
    expect(list().props('selectedId')).toBe('snap-3')
  })

  it('loads both picked bodies and passes the decoded text to the compare', async () => {
    await mountAt()
    await flushPromises()
    expect(getSnapshot).toHaveBeenCalledWith('snap-2')
    expect(getSnapshot).toHaveBeenCalledWith('snap-3')
    const compare = wrapper!.findComponent(SnapshotCompare)
    expect(compare.props('older')).toBe('舊的開頭，新增一句')
    expect(compare.props('newer')).toBe(`新的開頭，提及${formatToken({ kind: 'entry', entryId: 'ent1' })}`)
  })

  it('resolves a mention token to its name and falls back to the raw token', async () => {
    await mountAt()
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 250))
    await flushPromises()
    const mentionLabel = wrapper!.findComponent(SnapshotCompare).props('mentionLabel') as (token: string) => string
    expect(mentionLabel('e:ent1')).toBe('林小安')
    expect(mentionLabel('a:x:y')).toBe('a:x:y')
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

  it('asks before restoring the selected snapshot, as the status message', async () => {
    await mountAt()
    list().vm.$emit('select', 'snap-2')
    await flushPromises()
    button('還原此份').click()
    const toast = useToastStore()
    expect(restoreSnapshot).not.toHaveBeenCalled()
    expect(toast.current?.action?.confirmLabel).toBe('確認還原 Confirm restore')
    expect(toast.current?.text).toContain('確認還原至')
  })

  it('restores the selected snapshot after confirm, reloads and shows one success message', async () => {
    await mountAt()
    list().vm.$emit('select', 'snap-2')
    await flushPromises()
    button('還原此份').click()
    const toast = useToastStore()
    const action = toast.current!.action!
    toast.clear()
    await action.onConfirm()
    await flushPromises()
    expect(restoreSnapshot).toHaveBeenCalledWith('snap-2', { mergeWindowMinutes: 30, retention: 200 })
    expect(listSnapshots).toHaveBeenCalledTimes(2)
    expect(toast.current?.kind).toBe('success')
    expect(toast.current?.action).toBeUndefined()
  })

  it('restores nothing when the confirm is cancelled', async () => {
    await mountAt()
    button('還原此份').click()
    const toast = useToastStore()
    toast.clear()
    await flushPromises()
    expect(restoreSnapshot).not.toHaveBeenCalled()
  })

  it('shows an error through the status message when restore fails', async () => {
    vi.mocked(restoreSnapshot).mockRejectedValue(new Error('還原失敗'))
    await mountAt()
    button('還原此份').click()
    const toast = useToastStore()
    await toast.current!.action!.onConfirm()
    await flushPromises()
    expect(toast.current?.kind).toBe('error')
    expect(toast.current?.text).toBe('操作失敗，請再試一次。 Action failed. Try again.')
  })

  it('shows the empty state with the only primary button and nothing to restore', async () => {
    vi.mocked(listSnapshots).mockResolvedValue([])
    await mountAt()
    expect(document.querySelector('.snap-empty')?.textContent).toContain('尚無快照')
    expect(document.querySelectorAll('[data-ui="button:primary"]')).toHaveLength(1)
    expect(button('還原此份').disabled).toBe(true)
    expect(wrapper!.findComponent(SnapshotCompare).exists()).toBe(false)
  })

  it('shows a note instead of a compare when only one snapshot exists', async () => {
    vi.mocked(listSnapshots).mockResolvedValue([rows[0]!])
    await mountAt()
    await flushPromises()
    expect(wrapper!.findComponent(SnapshotCompare).exists()).toBe(false)
    expect(document.body.textContent).toContain('只有一份快照')
    expect(button('還原此份').disabled).toBe(false)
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
    expect(primary.nextElementSibling).toBe(button('還原此份'))
  })

  it('shows the two settings in the tooltip and links to the editor tab of global settings', async () => {
    await mountAt()
    const settings = useSnapshotSettingsStore()
    const tooltip = document.querySelector('[role="tooltip"]')!
    expect(tooltip.textContent).toContain(`最大合併時間範圍：${settings.mergeWindowMinutes} 分鐘`)
    expect(tooltip.textContent).toContain(`每個場景保留份數：${settings.retention}`)
    expect(tooltip.querySelector('a')?.getAttribute('href')).toBe('/settings/global?tab=editor')
  })

  it('links back to the scene', async () => {
    await mountAt()
    expect(document.querySelector('.nl-history__back')?.getAttribute('href')).toBe('/write/s1')
  })
})
