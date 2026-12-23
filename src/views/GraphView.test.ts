import { createPinia, setActivePinia } from 'pinia'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearGraphPositions,
  getGraphData,
  getGraphPositions,
  getGraphSettings,
  setGraphPositions,
  setGraphSettings,
  GRAPH_SETTINGS_DEFAULTS,
  type GraphData,
} from '@/api/graph'
import { listTypes } from '@/api/world'
import GraphCanvas from '@/components/graph/GraphCanvas.vue'
import type { PlanNode } from '@/graph/drawPlan'
import { useInspectorStore } from '@/stores/inspector'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import GraphView from './GraphView.vue'

vi.mock('@/api/graph', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/graph')>()),
  getGraphData: vi.fn(),
  getGraphPositions: vi.fn(),
  getGraphSettings: vi.fn(),
  setGraphPositions: vi.fn(),
  clearGraphPositions: vi.fn(),
  setGraphSettings: vi.fn(),
}))
vi.mock('@/api/world', () => ({ listTypes: vi.fn() }))

const push = vi.fn()
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ push }),
}))

const node = (id: string, typeId: string, name: string) => ({
  id,
  name,
  handle: id,
  typeId,
  source: 'own' as const,
  hasImage: false,
})

const graph: GraphData = {
  version: 'v1',
  nodes: [node('a', 'char', '林默'), node('b', 'loc', '灰港'), node('c', 'char', '沈舟')],
  edges: [
    { id: 'e1', sourceId: 'a', targetId: 'b', kind: '出身', bidirectional: false, aliasesEnabled: true },
    { id: 'e2', sourceId: 'a', targetId: 'c', kind: '同伴', bidirectional: false, aliasesEnabled: true },
  ],
}

const types = [
  { entryType: { id: 'char', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source: 'own' as const },
  { entryType: { id: 'loc', name: '地點', color: 'entity-location', shape: 'diamond', sort: 1, systemKey: null, undeletable: false }, source: 'own' as const },
]

function mountView(): VueWrapper {
  const session = useSessionStore()
  session.info = {
    kind: 'project',
    path: '/x/project',
    id: 'id',
    name: '灰港之夜',
    groupStatus: null,
    groupId: null,
    groupFolder: null,
  }
  return track(mount(GraphView, { attachTo: document.body }))
}

/** Lets the mount-time load and any debounced saves run on the fake clock. */
async function settle(ms = 1000) {
  await vi.advanceTimersByTimeAsync(ms)
  await flushPromises()
}

const mounted: VueWrapper[] = []
function track(wrapper: VueWrapper): VueWrapper {
  mounted.push(wrapper)
  return wrapper
}

/** The sidebar is teleported out of the page, so the page's wrapper does not find it. */
const side = () => new DOMWrapper(document.querySelector<HTMLElement>('#shell-sidebar')!)
const rows = () => side().findAll('.graph-dir__row')
const listNames = () => side().findAll('.graph-dir__row .graph-dir__name').map((b) => b.text())
const typeBox = (name: string) => side().findAll('.graph-filters__row').find((row) => row.text().startsWith(name))!.find('input')
const openTab = (name: string) => side().findAll('[role="tab"]').find((tab) => tab.text().startsWith(name))!.trigger('click')

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = '<aside id="shell-sidebar"></aside><aside id="shell-inspector"></aside>'
  localStorage.removeItem('novelink.graph.tab')
  setActivePinia(createPinia())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.mocked(getGraphData).mockResolvedValue(graph)
  vi.mocked(getGraphPositions).mockResolvedValue([
    { entryId: 'a', x: 0, y: 0, pinned: false },
    { entryId: 'b', x: 200, y: 0, pinned: false },
  ])
  vi.mocked(getGraphSettings).mockResolvedValue(structuredClone(GRAPH_SETTINGS_DEFAULTS))
  vi.mocked(listTypes).mockResolvedValue(types)
  vi.mocked(setGraphPositions).mockResolvedValue(undefined)
  vi.mocked(clearGraphPositions).mockResolvedValue(undefined)
  vi.mocked(setGraphSettings).mockImplementation(async () => structuredClone(GRAPH_SETTINGS_DEFAULTS))
  push.mockReset()
})

afterEach(async () => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  // The next page waits for a graph that still moves.
  await vi.advanceTimersByTimeAsync(20_000)
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('GraphView states', () => {
  it('shows node and relation counts once loaded', async () => {
    const wrapper = mountView()
    await settle()
    expect(wrapper.find('.graph-stage__caption').text()).toContain('3 節點')
    expect(wrapper.find('.graph-stage__caption').text()).toContain('2 關係')
    expect(wrapper.attributes('aria-busy')).toBe('false')
  })

  it('shows an error toast and a retry action when loading fails', async () => {
    vi.mocked(getGraphData).mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountView()
    await settle()
    expect(useToastStore().current?.text).toContain('無法載入關係圖')
    expect(wrapper.find('.graph-stage__notice').text()).toContain('無法載入關係圖')
    expect(wrapper.find('.graph-stage__notice button').exists()).toBe(true)
  })

  it('shows the empty message for a graph without entries', async () => {
    vi.mocked(getGraphData).mockResolvedValueOnce({ version: 'e', nodes: [], edges: [] })
    const wrapper = mountView()
    await settle()
    expect(wrapper.find('.graph-stage__notice').text()).toContain('尚無條目可顯示')
  })

  it('draws a big graph like any other, with no limit', async () => {
    const many = Array.from({ length: 1600 }, (_, i) => node(`n${i}`, 'char', `N${i}`))
    vi.mocked(getGraphData).mockResolvedValueOnce({ version: 'big', nodes: many, edges: [] })
    vi.mocked(getGraphPositions).mockResolvedValueOnce(many.map(({ id }, i) => ({ entryId: id, x: i * 10, y: 0, pinned: false })))
    const wrapper = track(mountView())
    await settle(0)
    expect(wrapper.findComponent(GraphCanvas).props('nodes')).toHaveLength(1600)
    expect(wrapper.find('.graph-stage__notice').exists()).toBe(false)
  }, 30_000)
})

describe('GraphView placement and persistence', () => {
  it('places a node without a stored position and saves it after the debounce', async () => {
    mountView()
    await settle(0)
    expect(setGraphPositions).not.toHaveBeenCalled()
    await settle(500)
    expect(setGraphPositions).toHaveBeenCalledTimes(1)
    const [batch] = vi.mocked(setGraphPositions).mock.calls[0]
    // The new node is saved, and so is its unpinned neighbor "a" that was nudged. "b" is not a neighbor.
    expect(batch.map((p) => p.entryId)).toContain('c')
    expect(batch.map((p) => p.entryId)).not.toContain('b')
    expect(batch.every((p) => p.pinned === false)).toBe(true)
  })

  it('saves a type filter change as one settings write after the debounce', async () => {
    mountView()
    await settle()
    await openTab('過濾')
        await typeBox('地點').setValue(false)
    expect(setGraphSettings).not.toHaveBeenCalled()
    await settle(300)
    expect(setGraphSettings).toHaveBeenCalledTimes(1)
    expect(vi.mocked(setGraphSettings).mock.calls[0][0]).toMatchObject({ filters: { typeIds: ['loc'] } })
  })

  it('starts the alias switch from the saved filters', async () => {
    const saved = structuredClone(GRAPH_SETTINGS_DEFAULTS)
    saved.filters.showAliasOff = true
    vi.mocked(getGraphSettings).mockResolvedValueOnce(saved)
    mountView()
    await settle()
    await openTab('過濾')
    expect((side().find('input[data-testid="aliases-off"]').element as HTMLInputElement).checked).toBe(true)
  })

  it('saves the alias switch with the filters after the debounce', async () => {
    mountView()
    await settle()
    await openTab('過濾')
    await side().find('input[data-testid="aliases-off"]').setValue(true)
    await settle(300)
    expect(vi.mocked(setGraphSettings).mock.calls.at(-1)![0]).toMatchObject({ filters: { showAliasOff: true } })
  })

  it('shows one error toast when the settings write fails', async () => {
    vi.mocked(setGraphSettings).mockRejectedValueOnce(new Error('disk full'))
    mountView()
    await settle()
    await openTab('過濾')
    await side().find('input[data-testid="aliases-off"]').setValue(true)
    await settle(300)
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('re-lays out every node after a force change, including ones stored as pinned', async () => {
    vi.mocked(getGraphPositions).mockResolvedValueOnce([
      { entryId: 'a', x: 10, y: 20, pinned: true },
      { entryId: 'b', x: 200, y: 0, pinned: false },
      { entryId: 'c', x: 0, y: 150, pinned: false },
    ])
    mountView()
    await settle()
    await openTab('外觀')
    const slider = side().findAll('input[type="range"]').at(-1)!
    await slider.setValue('400')
    await settle(1000)
    expect(vi.mocked(setGraphSettings).mock.calls.at(-1)![0]).toMatchObject({ forces: { linkDistance: 400 } })
    const saved = vi.mocked(setGraphPositions).mock.calls.flatMap(([batch]) => batch)
    expect(saved.every((p) => p.pinned === false)).toBe(true)
  })

  it('re-layout clears stored positions and writes every node unpinned', async () => {
    mountView()
    await settle()
    await openTab('外觀')
    const actions = side().findAll('.graph-look__actions button')
    vi.mocked(setGraphPositions).mockClear()
    await actions[1].trigger('click')
    await flushPromises()
    expect(clearGraphPositions).toHaveBeenCalledTimes(1)
    expect(setGraphPositions).not.toHaveBeenCalled()
    await settle(20_000)
    const [batch] = vi.mocked(setGraphPositions).mock.calls.at(-1)!
    expect(batch.map((p) => p.entryId).sort()).toEqual(['a', 'b', 'c'])
    expect(batch.every((p) => p.pinned === false)).toBe(true)
  })
})

describe('GraphView sidebar', () => {
  it('keeps the zoom controls on every tab and lays nothing over the graph', async () => {
    const wrapper = mountView()
    await settle()
    for (const tab of ['目錄', '過濾', '外觀']) {
      await openTab(tab)
      expect(side().findAll('.graph-side__zoom button')).toHaveLength(3)
    }
    expect(wrapper.find('.graph-stage button, .graph-stage input').exists()).toBe(false)
  })

  it('lists every entry, and darkens the ones that the filters keep out of the graph', async () => {
    mountView()
    await settle()
    await openTab('過濾')
    await typeBox('地點').setValue(false)
    await openTab('目錄')
    const state = Object.fromEntries(rows().map((row) => [row.find('.graph-dir__name').text(), row.attributes('aria-disabled')]))
    expect(state).toEqual({ 林默: undefined, 沈舟: undefined, 灰港: 'true' })
  })

  it('with a main type shows its entries, and brings in what the picked entry is related to', async () => {
    const wrapper = mountView()
    await settle()
    const drawn = () => (wrapper.findComponent(GraphCanvas).props('nodes') as { id: string }[]).map((n) => n.id)
    await openTab('過濾')
    await side().find('[role="combobox"]').trigger('click')
    await side().findAll('[role="option"]').find((option) => option.text() === '角色')!.trigger('click')
    expect(drawn()).toEqual(['a', 'c'])
    await openTab('目錄')
    const place = rows().find((row) => row.text().startsWith('灰港'))!
    expect(place.attributes('aria-disabled')).toBeUndefined()
    const exposed = (wrapper.findComponent(GraphCanvas).vm as unknown as { $: { exposed: { centerOn: (id: string) => void } } }).$.exposed
    exposed.centerOn = vi.fn(() => expect(drawn()).toContain('b'))
    await place.trigger('click')
    await flushPromises()
    expect(drawn()).toEqual(['a', 'b', 'c'])
    expect(exposed.centerOn).toHaveBeenCalledWith('b')
    await settle(300)
    expect(vi.mocked(setGraphSettings).mock.calls.at(-1)![0]).toMatchObject({ filters: { mainTypeId: 'char' } })
  })

  it('shows everything when the main type was deleted', async () => {
    const saved = structuredClone(GRAPH_SETTINGS_DEFAULTS)
    saved.filters.mainTypeId = 'gone'
    vi.mocked(getGraphSettings).mockResolvedValueOnce(saved)
    const wrapper = mountView()
    await settle()
    expect(wrapper.findComponent(GraphCanvas).props('nodes')).toHaveLength(3)
  })

  it('keeps the size of a node when a filter hides its relations', async () => {
    const wrapper = mountView()
    await settle()
    const degrees = () => [...(wrapper.findComponent(GraphCanvas).props('degrees') as Map<string, number>)]
    const before = degrees()
    await openTab('過濾')
    await typeBox('地點').setValue(false)
    expect(degrees()).toEqual(before)
  })

  it('resets the looks without moving the graph, unless the forces were changed', async () => {
    mountView()
    await settle()
    vi.mocked(setGraphPositions).mockClear()
    await openTab('外觀')
    await side().findAll('input[type="range"]')[1].setValue('1.5')
    await side().findAll('.graph-look__actions button')[0].trigger('click')
    await settle(10_000)
    expect(vi.mocked(setGraphSettings).mock.calls.at(-1)![0]).toMatchObject({ display: { nodeSize: 1 } })
    expect(setGraphPositions).not.toHaveBeenCalled()
  })

  it('centres an entry picked from the list', async () => {
    const wrapper = mountView()
    await settle()
    const exposed = (wrapper.findComponent(GraphCanvas).vm as unknown as { $: { exposed: { centerOn: (id: string) => void } } }).$.exposed
    exposed.centerOn = vi.fn()
    await rows()[1].trigger('click')
    await flushPromises()
    expect(exposed.centerOn).toHaveBeenCalledWith('c')
    expect(rows()[1].attributes('aria-pressed')).toBe('true')
  })
})

const inspectorPanel = () => document.querySelector<HTMLElement>('#shell-inspector')!

describe('GraphView right panel', () => {
  it('reports the panel content only while a node is selected', async () => {
    mountView()
    await settle()
    expect(useInspectorStore().hasContent).toBe(false)
    await rows()[0].trigger('click')
    expect(useInspectorStore().hasContent).toBe(true)
  })

  it('clears the selection when the panel is closed', async () => {
    const wrapper = mountView()
    await settle()
    await rows()[0].trigger('click')
    useInspectorStore().close()
    await flushPromises()
    expect(wrapper.find('.graph-stage__caption').text()).not.toContain('已選 Selected')
    expect(useInspectorStore().hasContent).toBe(false)
  })
})

describe('GraphView selection and navigation', () => {
  it('selects through the keyboard list, shows the inspector, and Escape clears it', async () => {
    const wrapper = mountView()
    await settle()
    expect(listNames()).toEqual(['林默', '沈舟', '灰港'])
    await rows()[0].trigger('click')
    expect(inspectorPanel().querySelector('.graph-inspector h2')?.textContent).toBe('林默')
    expect(wrapper.find('.graph-stage__caption').text()).toContain('已選 Selected 林默')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(inspectorPanel().querySelector('.graph-inspector h2')).toBeNull()
    expect(inspectorPanel().textContent).toContain('選取一個節點')
  })

  it('mounts the inspector into the app right panel and keeps it out of the page', async () => {
    const wrapper = mountView()
    await settle()
    expect(wrapper.find('.graph-inspector').exists()).toBe(false)
    expect(inspectorPanel().querySelector('.graph-inspector')).not.toBeNull()
  })

  it('lists the selected node neighbors and selects and centers one on click', async () => {
    const wrapper = mountView()
    await settle()
    await rows()[0].trigger('click')
    const links = inspectorPanel().querySelectorAll<HTMLButtonElement>('.graph-connections__row')
    expect(Array.from(links).map((link) => link.querySelector('.nl-item__name')?.textContent)).toEqual(['灰港', '沈舟'])
    const exposed = (wrapper.findComponent(GraphCanvas).vm as unknown as { $: { exposed: { centerOn: (id: string) => void } } }).$.exposed
    const centerOn = vi.fn(exposed.centerOn)
    exposed.centerOn = centerOn
    links[1].click()
    await flushPromises()
    expect(inspectorPanel().querySelector('.graph-inspector h2')?.textContent).toBe('沈舟')
    expect(centerOn).toHaveBeenCalledWith('c')
  })

  it('opens the selected entry in the database and adds a relation on its relations tab', async () => {
    mountView()
    await settle()
    await rows()[0].trigger('click')
    const actions = inspectorPanel().querySelectorAll<HTMLButtonElement>('.graph-inspector__actions button')
    actions[0].click()
    expect(push).toHaveBeenLastCalledWith('/db/char/a')
    actions[1].click()
    expect(push).toHaveBeenLastCalledWith('/db/char/a/relations')
  })

  it('refetches on window focus when the version changed and draws the new node', async () => {
    mountView()
    await settle()
    vi.mocked(getGraphData).mockResolvedValueOnce({ ...graph, version: 'v2', nodes: [...graph.nodes, node('d', 'char', '白鷺')] })
    window.dispatchEvent(new Event('focus'))
    await settle(0)
    expect(listNames()).toContain('白鷺')
  })
})

describe('GraphView live drag physics', () => {
  const storedAt = (pinnedA: boolean) => [
    { entryId: 'a', x: 10, y: 20, pinned: pinnedA },
    { entryId: 'b', x: 200, y: 0, pinned: false },
    { entryId: 'c', x: 0, y: 150, pinned: false },
  ]
  const canvasOf = (wrapper: VueWrapper) => wrapper.findComponent(GraphCanvas)
  const planNode = (wrapper: VueWrapper, id: string) => canvasOf(wrapper).props('nodes').find((n: { id: string }) => n.id === id)

  it('starts a stored node from its saved position even when it was stored as pinned', async () => {
    vi.mocked(getGraphPositions).mockResolvedValueOnce(storedAt(true))
    const wrapper = mountView()
    await settle()
    expect(planNode(wrapper, 'a')).toMatchObject({ x: 10, y: 20 })
    expect(canvasOf(wrapper).props('nodes')).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'b', x: 200, y: 0 })]))
  })

  const batches = () => vi.mocked(setGraphPositions).mock.calls.map(([batch]) => batch)
  const open = async () => {
    vi.mocked(getGraphPositions).mockResolvedValueOnce(storedAt(false))
    const wrapper = mountView()
    await settle()
    vi.mocked(setGraphPositions).mockClear()
    return { wrapper, canvas: canvasOf(wrapper).vm }
  }

  it('stores the whole graph once, unpinned, when it rests after a drag', async () => {
    const { wrapper, canvas } = await open()
    canvas.$emit('drag', 'a', { x: -900, y: 60 })
    await settle(3000)
    expect(batches()).toHaveLength(0)
    canvas.$emit('dragEnd', 'a')
    await settle(20_000)
    expect(batches()).toHaveLength(1)
    expect(batches()[0].map((p) => p.entryId).sort()).toEqual(['a', 'b', 'c'])
    expect(batches()[0].every((p) => !p.pinned)).toBe(true)
    for (const { entryId, x, y } of batches()[0]) expect(planNode(wrapper, entryId)).toMatchObject({ x, y })
  })

  it('keeps a node where it was dropped while a new entry is still being placed', async () => {
    // Only "a" and "b" are stored, so "c" and its neighbour "a" are being placed when the page opens.
    const wrapper = mountView()
    await flushPromises()
    canvasOf(wrapper).vm.$emit('drag', 'b', { x: 700, y: 500 })
    canvasOf(wrapper).vm.$emit('dragEnd', 'b')
    await settle(20_000)
    expect(planNode(wrapper, 'b')).toMatchObject({ x: 700, y: 500 })
    expect(batches().flat().find((p) => p.entryId === 'b')).toMatchObject({ x: 700, y: 500 })
  })

  const hidePlaces = async () => {
    await openTab('過濾')
    await typeBox('地點').setValue(false)
  }
  const at = (wrapper: VueWrapper, id: string) => {
    const { x, y } = planNode(wrapper, id)!
    return { x, y }
  }

  it('lays out what the filters leave as if nothing else were there, and stores none of it', async () => {
    const { wrapper } = await open()
    const before = at(wrapper, 'a')
    await hidePlaces()
    await settle(2000)
    // The two are alone now, so they stand around the middle.
    const [a, c] = [at(wrapper, 'a'), at(wrapper, 'c')]
    expect(a).not.toEqual(before)
    expect(Math.hypot(a.x + c.x, a.y + c.y)).toBeLessThan(60)
    expect(batches()).toHaveLength(0)
  })

  it('puts every node back in its stored place when the filters let go', async () => {
    const { wrapper } = await open()
    const stored = ['a', 'b', 'c'].map((id) => at(wrapper, id))
    await hidePlaces()
    await settle(2000)
    await typeBox('地點').setValue(true)
    await settle(2000)
    expect(['a', 'b', 'c'].map((id) => at(wrapper, id))).toEqual(stored)
    expect(batches()).toHaveLength(0)
  })

  it('gives the same picture for the same filters, also after a drag, and stores no drag of a filtered graph', async () => {
    const { wrapper, canvas } = await open()
    await hidePlaces()
    await settle(2000)
    const first = at(wrapper, 'a')
    canvas.$emit('drag', 'a', { x: -900, y: 60 })
    canvas.$emit('dragEnd', 'a')
    await settle(20_000)
    expect(at(wrapper, 'a')).not.toEqual(first)
    await typeBox('地點').setValue(true)
    await settle(2000)
    await typeBox('地點').setValue(false)
    await settle(2000)
    expect(at(wrapper, 'a')).toEqual(first)
    expect(batches()).toHaveLength(0)
  })

  it('takes no drag between a change of the filters and the layout for it', async () => {
    const { canvas } = await open()
    await hidePlaces()
    canvas.$emit('drag', 'a', { x: -900, y: 60 })
    canvas.$emit('dragEnd', 'a')
    await settle(20_000)
    expect(batches()).toHaveLength(0)
  })

  it('opens with the filters on without showing the places of the whole graph', async () => {
    vi.mocked(getGraphSettings).mockResolvedValueOnce({ ...structuredClone(GRAPH_SETTINGS_DEFAULTS), filters: { ...GRAPH_SETTINGS_DEFAULTS.filters, typeIds: ['loc'] } })
    vi.mocked(getGraphPositions).mockResolvedValueOnce(storedAt(false))
    const wrapper = mountView()
    await flushPromises()
    expect(canvasOf(wrapper).props('nodes')).toEqual([])
    await settle(2000)
    expect(canvasOf(wrapper).props('nodes')).toHaveLength(2)
  })

  it('moves nothing that is there when a selection brings in its neighbors', async () => {
    vi.mocked(getGraphSettings).mockResolvedValueOnce({ ...structuredClone(GRAPH_SETTINGS_DEFAULTS), filters: { ...GRAPH_SETTINGS_DEFAULTS.filters, mainTypeId: 'char' } })
    const { wrapper, canvas } = await open()
    await settle(2000)
    const before = (canvasOf(wrapper).props('nodes') as PlanNode[]).map(({ id, x, y }) => ({ id, x, y }))
    canvas.$emit('select', 'a')
    await settle(2000)
    const after = (canvasOf(wrapper).props('nodes') as PlanNode[]).map(({ id, x, y }) => ({ id, x, y }))
    expect(after.length).toBeGreaterThan(before.length)
    expect(after).toEqual(expect.arrayContaining(before))
    canvas.$emit('select', null)
    await settle(2000)
    expect((canvasOf(wrapper).props('nodes') as PlanNode[]).map(({ id, x, y }) => ({ id, x, y }))).toEqual(before)
    expect(batches()).toHaveLength(0)
  })

  it('without motion moves only the dragged node, and the others at once when it is let go', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    const { wrapper, canvas } = await open()
    canvas.$emit('drag', 'a', { x: -900, y: 60 })
    await settle(500)
    expect(planNode(wrapper, 'b')).toMatchObject({ x: 200, y: 0 })
    canvas.$emit('dragEnd', 'a')
    await settle(1000)
    expect(batches()).toHaveLength(1)
    expect(planNode(wrapper, 'b')!.x).toBeLessThan(200)
    vi.unstubAllGlobals()
  })
})

describe('GraphView first layout', () => {
  const people = Array.from({ length: 30 }, (_, i) => node(`n${i}`, 'char', `N${i}`))
  const big: GraphData = {
    version: 'g',
    nodes: people,
    edges: people.slice(1).map((_, i) => ({ id: `e${i}`, sourceId: 'n0', targetId: `n${i + 1}`, kind: '同伴', bidirectional: false, aliasesEnabled: true })),
  }
  const drawn = (wrapper: VueWrapper) => wrapper.findComponent(GraphCanvas).props('nodes') as { id: string; x: number; y: number }[]
  const saves = () => vi.mocked(setGraphPositions).mock.calls

  beforeEach(() => {
    vi.mocked(setGraphPositions).mockClear()
    vi.mocked(getGraphData).mockResolvedValue(big)
    vi.mocked(getGraphPositions).mockResolvedValue([])
  })

  it('stores nothing until the nodes rest, and then what it draws', async () => {
    const wrapper = mountView()
    await settle(1000)
    expect(drawn(wrapper)).toHaveLength(30)
    expect(saves()).toHaveLength(0)
    await settle(20_000)
    expect(saves()).toHaveLength(1)
    expect(saves()[0][0].map((p) => [p.entryId, p.x, p.y])).toEqual(drawn(wrapper).map((n) => [n.id, n.x, n.y]))
  })

  it('without motion shows the result at once, with the whole graph in view', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
    const wrapper = mountView()
    await settle(1000)
    expect(drawn(wrapper)).toHaveLength(30)
    const view = wrapper.findComponent(GraphCanvas).emitted('viewChange')!.at(-1)![0] as { zoom: number; panX: number; panY: number }
    for (const { x, y } of drawn(wrapper)) {
      expect(x * view.zoom + view.panX).toBeGreaterThan(0)
      expect(x * view.zoom + view.panX).toBeLessThan(1000)
      expect(y * view.zoom + view.panY).toBeGreaterThan(0)
      expect(y * view.zoom + view.panY).toBeLessThan(800)
    }
    vi.unstubAllGlobals()
  })

  it('opens at the stored positions, moves nothing and stores nothing', async () => {
    const stored = people.map(({ id }, i) => ({ entryId: id, x: i * 40, y: i, pinned: false }))
    vi.mocked(getGraphPositions).mockResolvedValue(stored)
    const wrapper = mountView()
    const at = () => drawn(wrapper).map((n) => ({ entryId: n.id, x: n.x, y: n.y, pinned: false }))
    await settle(20)
    expect(at()).toEqual(stored)
    await settle(20_000)
    expect(at()).toEqual(stored)
    expect(saves()).toHaveLength(0)
  })

  it('finishes and stores the whole layout when the page closes while the nodes still move', async () => {
    const wrapper = mountView()
    await settle(100)
    wrapper.unmount()
    await settle(2000)
    expect(saves()).toHaveLength(1)
    expect(saves()[0][0]).toHaveLength(30)
  })

  it('stores nothing in another project that was opened meanwhile', async () => {
    const wrapper = mountView()
    await settle(100)
    wrapper.unmount()
    useSessionStore().info = { ...useSessionStore().info!, id: 'other' }
    await settle(20_000)
    expect(saves()).toHaveLength(0)
  })

  it('starts over when the entries change while the nodes still move', async () => {
    const wrapper = mountView()
    await settle(100)
    vi.mocked(getGraphData).mockResolvedValue({ ...big, version: 'g2', nodes: [...people, node('late', 'char', '晚到')] })
    window.dispatchEvent(new Event('focus'))
    await settle(20_000)
    expect(drawn(wrapper)).toHaveLength(31)
    expect(saves()).toHaveLength(1)
    expect(saves()[0][0]).toHaveLength(31)
  })
})
