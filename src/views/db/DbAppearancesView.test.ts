import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h, type Component } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import {
  getManuscriptTree,
  getSceneAppearances,
  getScenesMentioning,
  type ManuscriptNode,
} from '@/api/manuscript'
import { getTypeCounts } from '@/api/summary'
import { getEntry, listEntryAliases, listTypes, type EffectiveType } from '@/api/world'
import ViewBar from '@/components/db/ViewBar.vue'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import DbAppearancesView from './DbAppearancesView.vue'
import DbEntryLayout from './DbEntryLayout.vue'

const appearancesRoute = { path: 'appearances', component: DbAppearancesView, meta: { entryTab: 'appearances' } }

vi.mock('@/api/manuscript')
vi.mock('@/api/summary')
vi.mock('@/api/world')
vi.mock('@/components/db/entry/EntryHeader.vue', async () => {
  const { defineComponent, h: create } = await import('vue')
  return {
    default: defineComponent({
      props: ['typeId', 'entryId', 'entryName', 'typeName', 'typeShape', 'typeColor', 'source', 'tab'],
      setup(props) {
        return () => create('div', { class: 'header-stub', 'data-name': props.entryName, 'data-tab': props.tab })
      },
    }),
  }
})

const characterType: EffectiveType = {
  entryType: { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false },
  source: 'own',
}

// v1 > c1 > s2; v1 > c2 > s1, s3; v2 > c3 > s4
const tree: ManuscriptNode[] = [
  { id: 'v1', parentId: null, kind: 'volume', title: '卷一', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 'v2', parentId: null, kind: 'volume', title: '卷二', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
  { id: 'c1', parentId: 'v1', kind: 'chapter', title: '一', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 'c2', parentId: 'v1', kind: 'chapter', title: '二', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
  { id: 'c3', parentId: 'v2', kind: 'chapter', title: '三', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 's1', parentId: 'c2', kind: 'scene', title: '甲', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 's2', parentId: 'c1', kind: 'scene', title: '乙', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
  { id: 's3', parentId: 'c2', kind: 'scene', title: '丙', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
  { id: 's4', parentId: 'c3', kind: 'scene', title: '丁', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
]

const stub: Component = { render: () => h('div') }

const appearances: Record<string, { entryId: string; count: number; name: string | null; typeId: string | null }[]> = {
  s1: [{ entryId: 'e1', count: 2, name: null, typeId: null }],
  s3: [
    { entryId: 'e1', count: 5, name: null, typeId: null },
    { entryId: 'e2', count: 1, name: null, typeId: null },
  ],
  s4: [{ entryId: 'e1', count: 1, name: null, typeId: null }],
}

async function mountView(kind: 'project' | 'group' = 'project') {
  const pinia = createPinia()
  setActivePinia(pinia)
  const pushError = vi.spyOn(useToastStore(), 'pushError')
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  const prefix = kind === 'group' ? '/group/db' : '/db'
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId', component: stub },
      { path: '/db/:typeId/:entryId', component: DbEntryLayout, children: [appearancesRoute] },
      { path: '/group/db/:typeId', component: stub },
      { path: '/group/db/:typeId/:entryId', component: DbEntryLayout, children: [appearancesRoute] },
    ],
  })
  await router.push(`${prefix}/t-char/e1/appearances`)
  await router.isReady()
  const wrapper = mount({ render: () => h(RouterView) }, { global: { plugins: [pinia, router] } })
  await flushPromises()
  return { wrapper, pushError }
}

function items(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll('li').map((li) => li.text())
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listTypes).mockResolvedValue([characterType])
  vi.mocked(getTypeCounts).mockResolvedValue([])
  vi.mocked(getEntry).mockResolvedValue({ id: 'e1', handle: 'e1', name: '林默', typeId: 't-char', source: 'own', handleSync: false, createdAt: 1, updatedAt: 1 })
  vi.mocked(listEntryAliases).mockResolvedValue([{ id: 'a1', text: '林默', isPrimary: true, key: null, origin: 'own' }])
  vi.mocked(getManuscriptTree).mockResolvedValue(tree)
  vi.mocked(getScenesMentioning).mockResolvedValue(['s4', 's3', 's1'])
  vi.mocked(getSceneAppearances).mockImplementation((sid) => Promise.resolve(appearances[sid] ?? []))
})

describe('DbAppearancesView project list', () => {
  it('lists mentioning scenes by their volume and chapter path in manuscript order', async () => {
    const { wrapper } = await mountView()
    expect(items(wrapper)).toEqual([
      '第 1 卷 Volume 1 › 第 2 章 Chapter 2 › 場景 1 Scene 1提及 2 次 2 mentions',
      '第 1 卷 Volume 1 › 第 2 章 Chapter 2 › 場景 2 Scene 2提及 5 次 5 mentions',
      '第 2 卷 Volume 2 › 第 1 章 Chapter 1 › 場景 1 Scene 1提及 1 次 1 mentions',
    ])
  })

  it('counts only mentions of this entry', async () => {
    const { wrapper } = await mountView()
    expect(items(wrapper)[1]).toContain('提及 5 次')
    expect(getSceneAppearances).toHaveBeenCalledTimes(3)
  })

  it('sorts by mention count when asked', async () => {
    const { wrapper } = await mountView()
    wrapper.findComponent(ViewBar).vm.$emit('update:sort', 'mentions')
    await flushPromises()
    expect(items(wrapper).map((t) => t.match(/提及 \d+ 次/)?.[0])).toEqual(['提及 5 次', '提及 2 次', '提及 1 次'])
  })

  it('wraps the list in a ViewBar with sort only', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.findComponent(ViewBar).exists()).toBe(true)
    expect(wrapper.find('[role="toolbar"]').text()).toContain('章節順序')
    expect(wrapper.find('[role="radiogroup"][aria-label="檢視方式 View mode"]').exists()).toBe(false)
  })

  it('passes the appearances tab to the header', async () => {
    const { wrapper } = await mountView()
    expect(wrapper.find('.header-stub').attributes('data-tab')).toBe('appearances')
  })

  it('shows the empty state only after loading finishes', async () => {
    vi.mocked(getScenesMentioning).mockResolvedValue([])
    const { wrapper } = await mountView()
    expect(wrapper.text()).toContain('這個條目還沒有出現在任何場景')
    expect(wrapper.text()).not.toContain('載入中')
    expect(wrapper.findAll('li')).toHaveLength(0)
  })

  it('shows loading and no empty state while the scenes are pending', async () => {
    vi.mocked(getScenesMentioning).mockReturnValue(new Promise(() => {}))
    const { wrapper } = await mountView()
    expect(wrapper.text()).toContain('載入中… Loading')
    expect(wrapper.text()).not.toContain('這個條目還沒有出現在任何場景')
  })

  it('pushes a toast and no inline error when loading fails', async () => {
    vi.mocked(getEntry).mockRejectedValue(new Error('boom'))
    const { wrapper, pushError } = await mountView()
    expect(pushError).toHaveBeenCalledWith(expect.any(Error))
    expect(useToastStore().current).toMatchObject({ text: '操作失敗，請再試一次。 Action failed. Try again.', kind: 'error' })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('這個條目還沒有出現在任何場景')
  })

  it('does not show the empty state when the manuscript fails to load', async () => {
    vi.mocked(getManuscriptTree).mockRejectedValue(new Error('boom'))
    const { wrapper, pushError } = await mountView()
    expect(pushError).toHaveBeenCalledWith(expect.any(Error))
    expect(wrapper.text()).not.toContain('這個條目還沒有出現在任何場景')
    expect(wrapper.text()).not.toContain('載入中')
  })
})

describe('DbAppearancesView group session', () => {
  it('shows the group message and makes no manuscript calls', async () => {
    const { wrapper } = await mountView('group')
    expect(wrapper.text()).toContain('群組沒有稿件，出現章節只在專案中顯示')
    expect(getScenesMentioning).not.toHaveBeenCalled()
    expect(getManuscriptTree).not.toHaveBeenCalled()
    expect(getSceneAppearances).not.toHaveBeenCalled()
    expect(wrapper.findComponent(ViewBar).exists()).toBe(false)
  })
})
