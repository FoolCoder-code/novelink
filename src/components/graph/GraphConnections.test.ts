import { createPinia, setActivePinia } from 'pinia'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import EntityShape from '@/components/db/EntityShape.vue'
import ViewBar from '@/components/db/ViewBar.vue'
import type { Connection } from '@/graph/connections'
import GraphConnections from './GraphConnections.vue'

function connection(edgeId: string, direction: Connection['direction'], name: string, kind: string, typeId = 'char'): Connection {
  const typeName = typeId === 'char' ? 'Role' : 'Place'
  return { edgeId, kind, direction, other: { id: `n-${edgeId}`, name, typeId, typeName, shape: 'circle', color: 'entity-character' } }
}

const connections: Connection[] = [
  connection('e1', 'out', 'Beta', 'zeta'),
  connection('e2', 'in', 'alpha', 'eta', 'loc'),
  connection('e3', 'both', 'Gamma', 'beta'),
  connection('e4', 'out', 'Delta', 'alpha', 'loc'),
]

let wrapper: VueWrapper | null = null

function mountWith(list: Connection[]): VueWrapper {
  wrapper = mount(GraphConnections, { props: { connections: list }, attachTo: document.body })
  return wrapper
}

const groupEls = (w: VueWrapper) => w.findAll('.graph-connections__group')
const rowNames = (w: VueWrapper) => w.findAll('.graph-connections__name').map((el) => el.text())

beforeEach(() => setActivePinia(createPinia()))

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

describe('GraphConnections groups', () => {
  it('shows incoming, outgoing and two-way groups with their counts', () => {
    const w = mountWith(connections)
    const headings = w.findAll('.graph-connections__toggle').map((el) => el.text())
    expect(headings).toEqual(['被指向 Incoming1', '指向 Outgoing2', '雙向 Two-way1'])
    expect(groupEls(w).map((g) => g.find('.graph-connections__count').text())).toEqual(['1', '2', '1'])
  })

  it('keeps every group expanded by default', () => {
    const w = mountWith(connections)
    const toggles = w.findAll('.graph-connections__toggle')
    expect(toggles.map((t) => t.attributes('aria-expanded'))).toEqual(['true', 'true', 'true'])
    expect(w.findAll('.graph-connections__row')).toHaveLength(4)
  })

  it('collapses and expands one group with aria-expanded and keeps the others open', async () => {
    const w = mountWith(connections)
    const outgoing = w.findAll('.graph-connections__toggle')[1]
    await outgoing.trigger('click')
    expect(outgoing.attributes('aria-expanded')).toBe('false')
    expect(groupEls(w)[1].findAll('.graph-connections__row')).toHaveLength(0)
    expect(groupEls(w)[0].findAll('.graph-connections__row')).toHaveLength(1)
    await outgoing.trigger('click')
    expect(outgoing.attributes('aria-expanded')).toBe('true')
    expect(groupEls(w)[1].findAll('.graph-connections__row')).toHaveLength(2)
  })

  it('shows the no-relation message when there are no connections', () => {
    const w = mountWith([])
    expect(w.find('.graph-connections__status').text()).toBe('尚無關係。 No relations yet.')
    expect(w.findAll('.graph-connections__row')).toHaveLength(0)
  })
})

describe('GraphConnections rows', () => {
  it('shows the marker, name and relation kind in each row', () => {
    const w = mountWith([connections[1]])
    const row = w.find('.graph-connections__row')
    expect(row.find('.graph-connections__name').text()).toBe('alpha')
    expect(row.find('.graph-connections__kind').text()).toBe('eta')
    expect(row.findComponent(EntityShape).props()).toMatchObject({ shape: 'circle', color: 'entity-character' })
  })

  it('emits select with the neighbor id when a row is clicked', async () => {
    const w = mountWith(connections)
    await w.findAll('.graph-connections__row')[3].trigger('click')
    expect(w.emitted('select')).toEqual([['n-e3']])
  })

  it('moves focus between rows with the arrow, Home and End keys', async () => {
    const w = mountWith(connections)
    const rows = w.findAll<HTMLButtonElement>('.graph-connections__row')
    rows[0].element.focus()
    await rows[0].trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[1].element)
    await rows[1].trigger('keydown', { key: 'End' })
    expect(document.activeElement).toBe(rows[3].element)
    await rows[3].trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rows[3].element)
    await rows[3].trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(rows[2].element)
    await rows[2].trigger('keydown', { key: 'Home' })
    expect(document.activeElement).toBe(rows[0].element)
  })

  it('ignores keys that are not list navigation', async () => {
    const w = mountWith(connections)
    const rows = w.findAll<HTMLButtonElement>('.graph-connections__row')
    rows[0].element.focus()
    await rows[0].trigger('keydown', { key: 'a' })
    expect(document.activeElement).toBe(rows[0].element)
  })
})

describe('GraphConnections filter and sort', () => {
  it('filters by neighbor type', async () => {
    const w = mountWith(connections)
    await w.find('select').setValue('loc')
    expect(rowNames(w)).toEqual(['alpha', 'Delta'])
  })

  it('filters by name text without regard to case', async () => {
    const w = mountWith(connections)
    await w.find('input[type="search"]').setValue('GAMMA')
    expect(rowNames(w)).toEqual(['Gamma'])
    expect(w.findAll('.graph-connections__count').map((c) => c.text())).toEqual(['0', '0', '1'])
  })

  it('shows the no-match message when filters remove every row', async () => {
    const w = mountWith(connections)
    await w.find('input[type="search"]').setValue('zzz')
    expect(w.find('.graph-connections__status').text()).toBe('沒有符合篩選的節點。 No matching nodes.')
  })

  it('sorts rows inside each group by the ViewBar choice', async () => {
    const w = mountWith(connections)
    expect(rowNames(w)).toEqual(['alpha', 'Beta', 'Delta', 'Gamma'])
    w.findComponent(ViewBar).vm.$emit('update:sort', 'kind')
    await w.vm.$nextTick()
    expect(rowNames(w)).toEqual(['alpha', 'Delta', 'Beta', 'Gamma'])
  })
})
