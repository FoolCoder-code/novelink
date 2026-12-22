import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { GRAPH_SETTINGS_DEFAULTS, type GraphFilters } from '@/api/graph'
import type { DirectoryRow } from '@/graph/directory'
import GraphDirectory from './GraphDirectory.vue'
import GraphSidebar from './GraphSidebar.vue'

const row = (i: number, extra: Partial<DirectoryRow> = {}): DirectoryRow => ({ id: `e${i}`, name: `條目${i}`, handle: `e${i}`, typeId: 'char', typeName: '角色', shape: 'circle', color: 'entity-character', relations: 10_000 - i, hidden: false, shown: true, ...extra })
const types = [{ id: 'char', name: '角色', color: 'entity-character', shape: 'circle', count: 2 }]

beforeEach(() => {
  setActivePinia(createPinia())
  localStorage.clear()
})

const mountSide = (filters: Partial<GraphFilters> = {}) =>
  mount(GraphSidebar, { attachTo: document.body, props: { settings: structuredClone(GRAPH_SETTINGS_DEFAULTS), filters: { ...GRAPH_SETTINGS_DEFAULTS.filters, ...filters }, rareBelow: 0, types, kinds: [], rows: [row(0), row(1)], selectedId: null, zoomPercent: 30 } })

describe('GraphSidebar', () => {
  const selected = (wrapper: ReturnType<typeof mountSide>) => wrapper.findAll('[role="tab"]').map((tab) => tab.attributes('aria-selected') === 'true')

  it('opens on the list of entries and remembers the tab for the next time', async () => {
    const wrapper = mountSide()
    expect(wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual(['目錄', '過濾', '外觀'])
    expect(selected(wrapper)).toEqual([true, false, false])
    await wrapper.findAll('[role="tab"]')[2].trigger('click')
    wrapper.unmount()
    expect(selected(mountSide())).toEqual([false, false, true])
  })

  it('falls back to the list for a saved tab that does not exist', () => {
    localStorage.setItem('novelink.graph.tab', 'gone')
    expect(selected(mountSide())[0]).toBe(true)
  })

  it('opens the looks for a machine that had the forces open, which moved there', () => {
    localStorage.setItem('novelink.graph.tab', 'forces')
    expect(selected(mountSide())).toEqual([false, false, true])
  })

  it('counts the filters that are on, so missing entries are explained', () => {
    expect(mountSide().find('.graph-side__badge').exists()).toBe(false)
    expect(mountSide({ search: '林', showOrphans: false }).find('.graph-side__badge').text()).toBe('2')
  })

  it('moves between the tabs with the arrow keys, around the ends', async () => {
    const wrapper = mountSide()
    await wrapper.findAll('[role="tab"]')[0].trigger('keydown', { key: 'ArrowLeft' })
    expect(selected(wrapper)).toEqual([false, false, true])
    await wrapper.vm.$nextTick()
    expect(document.activeElement).toBe(wrapper.findAll('[role="tab"]')[2].element)
  })

  it('sends the zoom actions', async () => {
    const wrapper = mountSide()
    for (const button of wrapper.findAll('.graph-side__zoom button')) await button.trigger('click')
    expect(wrapper.emitted('zoomBy')).toEqual([[0.8], [1.25]])
    expect(wrapper.emitted('fit')).toHaveLength(1)
    expect(wrapper.find('.graph-side__percent').text()).toBe('30%')
  })
})

describe('GraphDirectory', () => {
  const mountList = (rows: DirectoryRow[], selectedId: string | null = null) => mount(GraphDirectory, { attachTo: document.body, props: { rows, types: ['char'], selectedId } })
  const names = (wrapper: ReturnType<typeof mountList>) => wrapper.findAll('.graph-dir__row').map((r) => r.find('.graph-dir__name').text())

  it('draws only the lines in view of a long list, and scrolls to the selected one', async () => {
    const wrapper = mountList(Array.from({ length: 5000 }, (_, i) => row(i)))
    expect(names(wrapper).length).toBeLessThan(60)
    expect(names(wrapper)[0]).toBe('條目0')
    await wrapper.setProps({ selectedId: 'e4000' })
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    expect(names(wrapper)).toContain('條目4000')
    expect(names(wrapper).length).toBeLessThan(60)
  })

  it('goes from row to row with the arrow keys and passes over hidden ones', async () => {
    const wrapper = mountList([row(0), row(1, { hidden: true }), row(2)])
    const rows = wrapper.findAll<HTMLElement>('.graph-dir__row')
    expect(rows.map((r) => r.attributes('tabindex'))).toEqual(['-1', '-1', '-1'])
    expect(wrapper.find('.graph-dir__heading').attributes('tabindex')).toBe('0')
    expect(rows[1].attributes()).toMatchObject({ 'aria-disabled': 'true' })
    rows[0].element.focus()
    await rows[0].trigger('keydown', { key: 'ArrowDown' })
    await wrapper.vm.$nextTick()
    expect(document.activeElement).toBe(rows[2].element)
  })

  it('follows the filters when asked to, and remembers it', async () => {
    const list = [row(0), row(1, { hidden: true, shown: false }), row(2, { shown: false })]
    const wrapper = mountList(list)
    expect(names(wrapper)).toEqual(['條目0', '條目1', '條目2'])
    await wrapper.find('[data-testid="follow"]').setValue(true)
    expect(names(wrapper)).toEqual(['條目0'])
    expect(wrapper.text()).toContain('1 條目')
    expect(names(mountList(list))).toEqual(['條目0'])
  })

  it('folds a type, remembers it, and opens it for an entry picked in the graph', async () => {
    const list = [row(0), row(1), row(2, { typeId: 'loc', typeName: '地點' })]
    const wrapper = mountList(list)
    await wrapper.findAll('.graph-dir__heading')[0].trigger('click')
    expect(names(wrapper)).toEqual(['條目2'])
    expect(wrapper.findAll('.graph-dir__heading')[0].attributes('aria-expanded')).toBe('false')
    expect(wrapper.text()).toContain('3 條目')
    const again = mountList(list)
    expect(names(again)).toEqual(['條目2'])
    await again.setProps({ selectedId: 'e1' })
    await again.vm.$nextTick()
    await again.vm.$nextTick()
    expect(names(again)).toEqual(['條目0', '條目1', '條目2'])
  })

  it('finds by name and says when nothing matches', async () => {
    const wrapper = mountList([row(0), row(1)])
    await wrapper.find('input[type="search"]').setValue('條目1')
    expect(names(wrapper)).toEqual(['條目1'])
    await wrapper.find('input[type="search"]').setValue('沒有')
    expect(wrapper.text()).toContain('沒有符合的條目')
  })
})
