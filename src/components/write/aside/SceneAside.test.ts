import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { getEntryFirstAppearance, getSceneAppearances, type Appearance } from '@/api/manuscript'
import { listEntrySummaries, type EntrySummary } from '@/api/summary'
import { listDerivedAliases, type DerivedAlias } from '@/api/timeline'
import { listSlots, listTypes, type EffectiveType, type Slot } from '@/api/world'
import { CLOSE, OPEN } from '@/db/mentionToken'
import { useInspectorStore } from '@/stores/inspector'
import { lastSavedAt } from '@/stores/saveStamp'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import SceneAside from './SceneAside.vue'

vi.mock('@/api/manuscript')
vi.mock('@/api/summary')
vi.mock('@/api/timeline')
vi.mock('@/api/world')

const types: EffectiveType[] = [
  { entryType: { id: 't-char', name: '角色', color: 'ember', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source: 'own' },
  { entryType: { id: 't-place', name: '地點', color: 'jade', shape: 'diamond', sort: 1, systemKey: null, undeletable: false }, source: 'own' },
]

const summarySlot: Slot = {
  id: 'sl-sum',
  typeId: 't-char',
  name: '簡介',
  kind: 'LONG_TEXT',
  required: false,
  showInList: false,
  optionsJson: null,
  sort: 0,
  systemKey: null,
  system: false,
}

function summary(id: string, name: string, mentionCount: number, text: string): EntrySummary {
  return {
    id,
    typeId: 't-char',
    handle: name,
    handleConflict: false,
    source: 'own',
    name,
    listValues: [{ slotId: 'sl-sum', valueJson: JSON.stringify(text) }],
    mentionCount,
    createdAt: 0,
    updatedAt: 0,
  }
}

const alias = (text: string): DerivedAlias => ({
  key: 'friend:x',
  relationId: 'r1',
  side: 'source',
  otherEntryId: 'e9',
  otherHandle: 'x',
  head: 'friend',
  values: [{ id: `v-${text}`, text, sort: 0 }],
  valueIds: [`v-${text}`], aliasesEnabled: true,
})

const sceneOne: Appearance[] = [
  { entryId: 'e1', count: 1, name: '沈舟', typeId: 't-char' },
  { entryId: 'e2', count: 6, name: '林默', typeId: 't-char' },
  { entryId: 'e3', count: 1, name: '灰港', typeId: 't-place' },
]

let wrapper: VueWrapper | null = null
let router: Router
let pinia: ReturnType<typeof createPinia>

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function mountAside(sceneId: string | null = 's1') {
  wrapper = mount(SceneAside, {
    props: { sceneId },
    global: { plugins: [pinia, router] },
    attachTo: document.body,
  })
  return wrapper
}

function rowNames(w: VueWrapper): string[] {
  return w.findAll('.nl-item__name').map((n) => n.text())
}

beforeEach(() => {
  vi.clearAllMocks()
  pinia = createPinia()
  setActivePinia(pinia)
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/write/:sceneId?', component: { render: () => null } },
      { path: '/db/:typeId/:entryId', component: { render: () => null } },
    ],
  })
  vi.mocked(getSceneAppearances).mockResolvedValue(sceneOne)
  vi.mocked(listTypes).mockResolvedValue(types)
  vi.mocked(listSlots).mockResolvedValue([summarySlot])
  vi.mocked(listEntrySummaries).mockResolvedValue([summary('e2', '林默', 42, '外地來的信差\n第二行')])
  vi.mocked(getEntryFirstAppearance).mockResolvedValue({ sceneId: 's1', path: ['第一卷', '第 1 章', '場景 1.1'], index: 0 })
  vi.mocked(listDerivedAliases).mockResolvedValue([alias('默'), alias('船夫')])
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  lastSavedAt.value = null
})

describe('SceneAside preview', () => {
  it('selects the most mentioned entry and fills the preview from its reads', async () => {
    const w = mountAside()
    await flushPromises()
    expect(getEntryFirstAppearance).toHaveBeenLastCalledWith('e2')
    expect(w.find('.nl-aside__name').text()).toBe('林默')
    expect(w.find('.nl-aside__summary').text()).toBe('外地來的信差')
    const facts = w.findAll('.nl-aside__fact').map((f) => f.text())
    expect(facts.find((t) => t.includes('首次出現'))).toContain('第一卷 / 第 1 章 / 場景 1.1')
    expect(facts.find((t) => t.includes('出現次數'))).toContain('42')
    expect(facts.find((t) => t.includes('別名'))).toContain('默、船夫')
    expect(w.find('.nl-aside__row[aria-current="true"]').text()).toContain('林默')
  })

  it('falls back to empty facts when the entry has no first appearance, aliases or summary', async () => {
    vi.mocked(getEntryFirstAppearance).mockResolvedValue(null)
    vi.mocked(listDerivedAliases).mockResolvedValue([])
    vi.mocked(listEntrySummaries).mockResolvedValue([summary('e2', '林默', 0, '')])
    const w = mountAside()
    await flushPromises()
    expect(w.find('.nl-aside__summary').exists()).toBe(false)
    expect(w.text()).toContain('尚未出現')
    expect(w.findAll('.nl-aside__fact').some((f) => f.text().includes('別名'))).toBe(false)
  })

  it('strips mention tokens from the summary', async () => {
    vi.mocked(listEntrySummaries).mockResolvedValue([
      summary('e2', '林默', 1, `去${OPEN}e:e9${CLOSE}的路`),
    ])
    const w = mountAside()
    await flushPromises()
    expect(w.find('.nl-aside__summary').text()).toBe('去的路')
  })
})

describe('SceneAside selection and actions', () => {
  it('shows the clicked entry in the preview and highlights its row', async () => {
    vi.mocked(listEntrySummaries).mockImplementation(async (typeId) =>
      typeId === 't-char' ? [summary('e1', '沈舟', 3, '船工')] : [],
    )
    vi.mocked(getEntryFirstAppearance).mockResolvedValue(null)
    const w = mountAside()
    await flushPromises()
    const shen = w.findAll('.nl-aside__row').find((r) => r.text().includes('沈舟'))
    await shen!.trigger('click')
    await flushPromises()
    expect(w.find('.nl-aside__name').text()).toBe('沈舟')
    expect(w.find('.nl-aside__row[aria-current="true"]').text()).toContain('沈舟')
  })

  it('ignores a slow preview response for an entry that is no longer selected', async () => {
    const slow = deferred<EntrySummary[]>()
    vi.mocked(listEntrySummaries).mockImplementation((typeId) =>
      typeId === 't-char' ? slow.promise : Promise.resolve([]),
    )
    const w = mountAside()
    await flushPromises()
    const place = w.findAll('.nl-aside__row').find((r) => r.text().includes('灰港'))
    await place!.trigger('click')
    await flushPromises()
    slow.resolve([summary('e2', '林默', 42, '外地來的信差')])
    await flushPromises()
    expect(w.find('.nl-aside__name').text()).toBe('灰港')
  })

  it('closes the card with its X in a panel that always stays open, and brings it back on the next row click', async () => {
    const w = mountAside()
    useSettingsStore(pinia).inspectorPersistent = true
    await flushPromises()
    await w.find('.nl-aside__close').trigger('click')
    expect(w.find('.nl-aside__card').exists()).toBe(false)
    await w.findAll('.nl-aside__row')[0].trigger('click')
    await flushPromises()
    expect(w.find('.nl-aside__card').exists()).toBe(true)
  })

  it('opens the entry in the database through the entry path', async () => {
    const push = vi.spyOn(router, 'push')
    const w = mountAside()
    await flushPromises()
    await w.find('.nl-aside__footer button').trigger('click')
    expect(push).toHaveBeenCalledWith(expect.stringContaining('/db/t-char/e2'))
  })
})

describe('SceneAside refresh and states', () => {
  it('reloads for the new scene and drops the old selection', async () => {
    const w = mountAside('s1')
    await flushPromises()
    vi.mocked(getSceneAppearances).mockResolvedValue([{ entryId: 'e3', count: 2, name: '灰港', typeId: 't-place' }])
    vi.mocked(getEntryFirstAppearance).mockResolvedValue(null)
    await w.setProps({ sceneId: 's2' })
    await flushPromises()
    expect(getSceneAppearances).toHaveBeenLastCalledWith('s2')
    expect(rowNames(w)).toEqual(['灰港'])
    expect(w.find('.nl-aside__name').text()).toBe('灰港')
  })

  it('reloads after a successful save and keeps the selected entry', async () => {
    const w = mountAside()
    await flushPromises()
    await w.findAll('.nl-aside__row')[1].trigger('click')
    await flushPromises()
    vi.mocked(getSceneAppearances).mockResolvedValue([
      { entryId: 'e1', count: 1, name: '沈舟', typeId: 't-char' },
      { entryId: 'e2', count: 9, name: '林默', typeId: 't-char' },
    ])
    lastSavedAt.value = Date.now()
    await flushPromises()
    expect(getSceneAppearances).toHaveBeenCalledTimes(2)
    expect(w.find('.nl-aside__count').text()).toBe('2')
    expect(w.find('.nl-aside__name').text()).toBe('沈舟')
  })

  it('discards a slow response from a scene the user has left', async () => {
    const slow = deferred<Appearance[]>()
    vi.mocked(getSceneAppearances).mockImplementation((id) =>
      id === 's1' ? slow.promise : Promise.resolve([{ entryId: 'e3', count: 4, name: '灰港', typeId: 't-place' }]),
    )
    vi.mocked(getEntryFirstAppearance).mockResolvedValue(null)
    const w = mountAside('s1')
    await w.setProps({ sceneId: 's2' })
    await flushPromises()
    slow.resolve(sceneOne)
    await flushPromises()
    expect(rowNames(w)).toEqual(['灰港'])
  })

  it('shows the plain empty sentence for a scene with no entries', async () => {
    vi.mocked(getSceneAppearances).mockResolvedValue([])
    const w = mountAside()
    await flushPromises()
    expect(w.text()).toContain('這個場景還沒有引用條目')
    expect(w.find('.nl-aside__preview').exists()).toBe(false)
  })

  it('reports a failed load through the status message only', async () => {
    vi.mocked(getSceneAppearances).mockRejectedValue(new Error('boom'))
    const w = mountAside()
    await flushPromises()
    expect(useToastStore(pinia).current?.kind).toBe('error')
    expect(w.find('.nl-aside__appearances').exists()).toBe(true)
    expect(w.find('.nl-aside__preview').exists()).toBe(false)
  })

  it('renders nothing when no scene is open', async () => {
    const w = mountAside(null)
    await flushPromises()
    expect(getSceneAppearances).not.toHaveBeenCalled()
    expect(w.find('.nl-aside').exists()).toBe(false)
  })
})

describe('SceneAside right panel', () => {
  it('reports the open entry preview as panel content', async () => {
    mountAside()
    await flushPromises()
    expect(useInspectorStore(pinia).hasContent).toBe(true)
  })

  it('reports no content for a scene with no entries', async () => {
    vi.mocked(getSceneAppearances).mockResolvedValue([])
    mountAside()
    await flushPromises()
    expect(useInspectorStore(pinia).hasContent).toBe(false)
  })

  it('closes the preview through the panel close and reports no content', async () => {
    const w = mountAside()
    await flushPromises()
    expect(w.find('.nl-aside__close').exists()).toBe(false)
    useInspectorStore(pinia).close()
    await flushPromises()
    expect(w.find('.nl-aside__card').exists()).toBe(false)
    expect(useInspectorStore(pinia).hasContent).toBe(false)
  })

  it('reports content again on the next row click', async () => {
    const w = mountAside()
    await flushPromises()
    useInspectorStore(pinia).close()
    await flushPromises()
    await w.findAll('.nl-aside__row')[0].trigger('click')
    await flushPromises()
    expect(useInspectorStore(pinia).hasContent).toBe(true)
  })

  it('reports no content once the scene is left', async () => {
    const w = mountAside()
    await flushPromises()
    w.unmount()
    wrapper = null
    expect(useInspectorStore(pinia).hasContent).toBe(false)
  })
})
