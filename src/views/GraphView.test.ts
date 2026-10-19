import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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

const hiddenListNames = (wrapper: VueWrapper) => wrapper.findAll('.graph-sr li button').map((b) => b.text())

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = '<aside id="shell-inspector"></aside>'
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

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('GraphView states', () => {
  it('shows node and relation counts once loaded', async () => {
    const wrapper = mountView()
    await settle()
    expect(wrapper.find('.graph-status').text()).toContain('3 節點')
    expect(wrapper.find('.graph-status').text()).toContain('2 關係')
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

  it('warns once with one info message when more than 1500 nodes are visible', async () => {
    const many = Array.from({ length: 1501 }, (_, i) => node(`n${i}`, 'char', `N${i}`))
    vi.mocked(getGraphData).mockResolvedValueOnce({ version: 'big', nodes: many, edges: [] })
    const wrapper = track(mountView())
    await settle(0)
    await flushPromises()
    expect(useToastStore().current?.kind).toBe('info')
    expect(useToastStore().current?.text).toContain('1500')
    expect(wrapper.findAll('.graph-sr li')).toHaveLength(0)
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
    const wrapper = mountView()
    await settle()
    const typeBox = wrapper.findAll('.graph-card input[type="checkbox"]')[1]
    await typeBox.setValue(false)
    expect(setGraphSettings).not.toHaveBeenCalled()
    await settle(300)
    expect(setGraphSettings).toHaveBeenCalledTimes(1)
    expect(vi.mocked(setGraphSettings).mock.calls[0][0]).toMatchObject({ filters: { typeIds: ['loc'] } })
  })

  it('starts the alias switch from the saved filters', async () => {
    const saved = structuredClone(GRAPH_SETTINGS_DEFAULTS)
    saved.filters.showAliasOff = true
    vi.mocked(getGraphSettings).mockResolvedValueOnce(saved)
    const wrapper = mountView()
    await settle()
    expect((wrapper.find('input[data-testid="aliases-off"]').element as HTMLInputElement).checked).toBe(true)
  })

  it('saves the alias switch with the filters after the debounce', async () => {
    const wrapper = mountView()
    await settle()
    await wrapper.find('input[data-testid="aliases-off"]').setValue(true)
    await settle(300)
    expect(vi.mocked(setGraphSettings).mock.calls.at(-1)![0]).toMatchObject({ filters: { showAliasOff: true } })
  })

  it('shows one error toast when the settings write fails', async () => {
    vi.mocked(setGraphSettings).mockRejectedValueOnce(new Error('disk full'))
    const wrapper = mountView()
    await settle()
    await wrapper.find('input[data-testid="aliases-off"]').setValue(true)
    await settle(300)
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('re-lays out every node after a force change, including ones stored as pinned', async () => {
    vi.mocked(getGraphPositions).mockResolvedValueOnce([
      { entryId: 'a', x: 10, y: 20, pinned: true },
      { entryId: 'b', x: 200, y: 0, pinned: false },
      { entryId: 'c', x: 0, y: 150, pinned: false },
    ])
    const wrapper = mountView()
    await settle()
    const slider = wrapper.findAll('.graph-card input[type="range"]').at(-1)!
    await slider.setValue('400')
    await settle(1000)
    expect(vi.mocked(setGraphSettings).mock.calls.at(-1)![0]).toMatchObject({ forces: { linkDistance: 400 } })
    const saved = vi.mocked(setGraphPositions).mock.calls.flatMap(([batch]) => batch)
    expect(saved.every((p) => p.pinned === false)).toBe(true)
  })

  it('re-layout clears stored positions and writes every node unpinned', async () => {
    const wrapper = mountView()
    await settle()
    const actions = wrapper.findAll('.graph-card__actions button')
    await actions[1].trigger('click')
    await flushPromises()
    expect(clearGraphPositions).toHaveBeenCalledTimes(1)
    const [batch] = vi.mocked(setGraphPositions).mock.calls.at(-1)!
    expect(batch.map((p) => p.entryId).sort()).toEqual(['a', 'b', 'c'])
    expect(batch.every((p) => p.pinned === false)).toBe(true)
  })
})

describe('GraphView overlay layout', () => {
  it('stacks the filter card and the zoom controls in one dock so they cannot overlap', async () => {
    const wrapper = mountView()
    await settle()
    const dock = wrapper.find('.graph-stage__dock')
    expect(dock.find('.graph-card').exists()).toBe(true)
    expect(dock.find('.graph-stage__zoom').exists()).toBe(true)
    expect(dock.findAll('.graph-stage__zoom button')).toHaveLength(3)
  })

  it('pins the dock to the top-left and makes the zoom group a non-shrinking flex child', () => {
    expect(readRule('.graph-stage__dock')).toMatch(/position:\s*absolute/)
    expect(readRule('.graph-stage__dock')).toMatch(/top:\s*12px/)
    expect(readRule('.graph-stage__dock')).toMatch(/bottom:\s*12px/)
    expect(readRule('.graph-stage__dock')).toMatch(/flex-direction:\s*column/)
    expect(readRule('.graph-stage__dock')).toMatch(/z-index:\s*\d+/)
    expect(readRule('.graph-stage__zoom')).not.toMatch(/position:\s*absolute/)
    expect(readRule('.graph-stage__zoom')).toMatch(/flex:\s*none/)
  })

  it('lets only the dock children take pointer events so the canvas stays usable', () => {
    expect(readRule('.graph-stage__dock')).toMatch(/pointer-events:\s*none/)
    expect(readRule('.graph-stage__dock > *')).toMatch(/pointer-events:\s*auto/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/views/GraphView.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}

const inspectorPanel = () => document.querySelector<HTMLElement>('#shell-inspector')!

describe('GraphView right panel', () => {
  it('reports the panel content only while a node is selected', async () => {
    const wrapper = mountView()
    await settle()
    expect(useInspectorStore().hasContent).toBe(false)
    await wrapper.findAll('.graph-sr li button')[0].trigger('click')
    expect(useInspectorStore().hasContent).toBe(true)
  })

  it('clears the selection when the panel is closed', async () => {
    const wrapper = mountView()
    await settle()
    await wrapper.findAll('.graph-sr li button')[0].trigger('click')
    useInspectorStore().close()
    await flushPromises()
    expect(wrapper.find('.graph-status').text()).not.toContain('已選 Selected')
    expect(useInspectorStore().hasContent).toBe(false)
  })
})

describe('GraphView selection and navigation', () => {
  it('selects through the keyboard list, shows the inspector, and Escape clears it', async () => {
    const wrapper = mountView()
    await settle()
    expect(hiddenListNames(wrapper)).toEqual(['林默', '灰港', '沈舟'])
    await wrapper.findAll('.graph-sr li button')[0].trigger('click')
    expect(inspectorPanel().querySelector('.graph-inspector h2')?.textContent).toBe('林默')
    expect(wrapper.find('.graph-status').text()).toContain('已選 Selected 林默')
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
    await wrapper.findAll('.graph-sr li button')[0].trigger('click')
    const rows = inspectorPanel().querySelectorAll<HTMLButtonElement>('.graph-connections__row')
    expect(Array.from(rows).map((row) => row.querySelector('.graph-connections__name')?.textContent)).toEqual(['沈舟', '灰港'])
    const exposed = (wrapper.findComponent(GraphCanvas).vm as unknown as { $: { exposed: { centerOn: (id: string) => void } } }).$.exposed
    const centerOn = vi.fn(exposed.centerOn)
    exposed.centerOn = centerOn
    rows[0].click()
    await flushPromises()
    expect(inspectorPanel().querySelector('.graph-inspector h2')?.textContent).toBe('沈舟')
    expect(centerOn).toHaveBeenCalledWith('c')
  })

  it('opens the selected entry in the database and adds a relation on its relations tab', async () => {
    const wrapper = mountView()
    await settle()
    await wrapper.findAll('.graph-sr li button')[0].trigger('click')
    const actions = inspectorPanel().querySelectorAll<HTMLButtonElement>('.graph-inspector__actions button')
    actions[0].click()
    expect(push).toHaveBeenLastCalledWith('/db/char/a')
    actions[1].click()
    expect(push).toHaveBeenLastCalledWith('/db/char/a/relations')
  })

  it('refetches on window focus when the version changed and draws the new node', async () => {
    const wrapper = mountView()
    await settle()
    vi.mocked(getGraphData).mockResolvedValueOnce({ ...graph, version: 'v2', nodes: [...graph.nodes, node('d', 'char', '白鷺')] })
    window.dispatchEvent(new Event('focus'))
    await settle(0)
    expect(hiddenListNames(wrapper)).toContain('白鷺')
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

  it('passes the saved graph forces to the canvas', async () => {
    const wrapper = mountView()
    await settle()
    expect(canvasOf(wrapper).props('forces')).toEqual(GRAPH_SETTINGS_DEFAULTS.forces)
  })

  it('starts a stored node from its saved position even when it was stored as pinned', async () => {
    vi.mocked(getGraphPositions).mockResolvedValueOnce(storedAt(true))
    const wrapper = mountView()
    await settle()
    expect(planNode(wrapper, 'a')).toMatchObject({ x: 10, y: 20 })
    expect(canvasOf(wrapper).props('nodes')).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'b', x: 200, y: 0 })]))
  })

  it('applies follow moves to the placed positions without saving anything', async () => {
    vi.mocked(getGraphPositions).mockResolvedValueOnce(storedAt(false))
    const wrapper = mountView()
    await settle()
    vi.mocked(setGraphPositions).mockClear()
    canvasOf(wrapper).vm.$emit('follow', [{ id: 'c', x: 33, y: 44 }])
    await flushPromises()
    expect(planNode(wrapper, 'c')).toMatchObject({ x: 33, y: 44 })
    await settle(1000)
    expect(setGraphPositions).not.toHaveBeenCalled()
  })

  it('saves followers unpinned in one debounced batch when the system rests', async () => {
    vi.mocked(getGraphPositions).mockResolvedValueOnce(storedAt(false))
    const wrapper = mountView()
    await settle()
    vi.mocked(setGraphPositions).mockClear()
    canvasOf(wrapper).vm.$emit('followEnd', [
      { id: 'b', x: 1, y: 2 },
      { id: 'c', x: 3, y: 4 },
    ])
    await settle(399)
    expect(setGraphPositions).not.toHaveBeenCalled()
    await settle(10)
    expect(setGraphPositions).toHaveBeenCalledTimes(1)
    const [batch] = vi.mocked(setGraphPositions).mock.calls[0]
    expect(batch).toEqual([
      { entryId: 'b', x: 1, y: 2, pinned: false },
      { entryId: 'c', x: 3, y: 4, pinned: false },
    ])
  })

  it('saves a released node unpinned even when it appears among the followers', async () => {
    vi.mocked(getGraphPositions).mockResolvedValueOnce(storedAt(false))
    const wrapper = mountView()
    await settle()
    vi.mocked(setGraphPositions).mockClear()
    const canvas = canvasOf(wrapper)
    canvas.vm.$emit('drag', 'a', 50, 60)
    canvas.vm.$emit('dragEnd', 'a')
    canvas.vm.$emit('followEnd', [
      { id: 'a', x: 99, y: 99 },
      { id: 'c', x: 3, y: 4 },
    ])
    await settle(500)
    expect(setGraphPositions).toHaveBeenCalledTimes(1)
    const [batch] = vi.mocked(setGraphPositions).mock.calls[0]
    expect(batch.find((p) => p.entryId === 'a')).toEqual({ entryId: 'a', x: 99, y: 99, pinned: false })
    expect(batch.find((p) => p.entryId === 'c')).toEqual({ entryId: 'c', x: 3, y: 4, pinned: false })
  })

  it('frees a released isolated node so the next follow moves it and saves it unpinned', async () => {
    vi.mocked(getGraphPositions).mockResolvedValueOnce(storedAt(false))
    const wrapper = mountView()
    await settle()
    vi.mocked(setGraphPositions).mockClear()
    const canvas = canvasOf(wrapper)
    canvas.vm.$emit('drag', 'c', 50, 60)
    canvas.vm.$emit('dragEnd', 'c')
    canvas.vm.$emit('followEnd', [{ id: 'c', x: 99, y: 99 }])
    await settle(500)
    const [batch] = vi.mocked(setGraphPositions).mock.calls[0]
    expect(batch).toEqual([{ entryId: 'c', x: 99, y: 99, pinned: false }])
  })
})
