import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { EffectiveEvent, Event, EventDate, EventSource, Lane } from '@/api/timeline'
import TimelineOrigin from './TimelineOrigin.vue'
import TimelineEventSidebar from './TimelineEventSidebar.vue'

const d = (year: number, month: number | null = null): EventDate => ({ year, month, day: null, hour: null })

function ev(id: string, title: string, start: EventDate | null, laneId: string | null, source: EventSource = 'own'): EffectiveEvent {
  const event: Event = { rulesetId: null,
    id,
    title,
    laneId,
    start,
    end: null,
    precision: start ? (start.month === null ? 'year' : 'month') : null,
    locationEntryId: null,
    sceneId: null,
    description: null,
    image: null,
    participants: [],
    createdAt: id.charCodeAt(0),
    updatedAt: 0,
  }
  return { event, source, overriddenFields: [] }
}

/** The declarations of the first rule whose selector is exactly `selector` in this component's style block. */
function declarations(selector: string): string {
  const source = readFileSync(join(process.cwd(), 'src/components/timeline/TimelineEventSidebar.vue'), 'utf8')
  const styles = source.slice(source.indexOf('<style scoped>'), source.indexOf('</style>'))
  const escaped = selector.replace(/[.>\s]/g, (c) => `\\${c}`)
  return styles.match(new RegExp(`(?:^|\\n|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

const lanes: Lane[] = [
  { rulesetId: 'gregorian', id: 'l1', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
  { rulesetId: 'gregorian', id: 'l2', name: '林默', sort: 1, shape: 'circle', color: null, origin: 'group' },
]

const events = [
  ev('a', 'Beta', d(5, 3), 'l1'),
  ev('b', 'alpha', d(2), 'l2', 'group'),
  ev('c', 'Gamma', null, null),
  ev('d', 'Delta', d(2), 'l1', 'overridden'),
]

beforeEach(() => setActivePinia(createPinia()))

type Wrapper = ReturnType<typeof mountList>

function mountList(props: { projectScope?: boolean; selectedId?: string | null } = {}) {
  return mount(TimelineEventSidebar, {
    props: { events, lanes, projectScope: true, selectedId: null, ...props },
  })
}

const titles = (wrapper: Wrapper) => wrapper.findAll('.tls__name').map((el) => el.text())
const headings = (wrapper: Wrapper) => wrapper.findAll('.tls__group-title').map((el) => el.text().replace(/\s*\d+$/, ''))

/** Opens the menu at `menuIndex` (0 group, 1 sort) and picks the item with `text`. */
async function pick(wrapper: Wrapper, menuIndex: number, text: string) {
  await wrapper.findAll('.nl-vb__menu')[menuIndex]!.trigger('click')
  await wrapper.findAll('[role="menuitemradio"]').find((el) => el.text().startsWith(text))!.trigger('click')
}

describe('TimelineEventSidebar rows', () => {
  it('shows each event with its title, lane and date at its precision, starting with the earliest', () => {
    const wrapper = mountList()
    expect(titles(wrapper)).toEqual(['alpha', 'Delta', 'Beta', 'Gamma'])
    expect(wrapper.findAll('.tls__meta').map((el) => el.text())).toEqual(['林默 · Y2', '主線 · Y2', '主線 · Y5-03', '未分軌 No lane · 未排程 Unscheduled'])
    wrapper.unmount()
  })

  it('shows one origin icon per event in a project with a group', () => {
    const wrapper = mountList()
    expect(wrapper.findAllComponents(TimelineOrigin).map((c) => c.props('origin'))).toEqual(['inherited', 'overridden', 'project', 'project'])
    wrapper.unmount()
  })

  it('shows only inherited and overridden icons outside a project with a group', () => {
    const wrapper = mountList({ projectScope: false })
    expect(wrapper.findAllComponents(TimelineOrigin).map((c) => c.props('origin'))).toEqual(['inherited', 'overridden'])
    wrapper.unmount()
  })

  it('marks the selected row as pressed and emits the row it is clicked on', async () => {
    const wrapper = mountList({ selectedId: 'a' })
    const beta = wrapper.findAll('.tls__row').find((row) => row.text().includes('Beta'))!
    expect(beta.attributes('aria-pressed')).toBe('true')
    await wrapper.findAll('.tls__row')[0]!.trigger('click')
    expect(wrapper.emitted('select')![0]![0]).toMatchObject({ event: { id: 'b' } })
    wrapper.unmount()
  })

  it('shows a message when nothing matches', async () => {
    const wrapper = mountList()
    await wrapper.find('input[type="search"]').setValue('zzz')
    expect(wrapper.findAll('.tls__row')).toHaveLength(0)
    expect(wrapper.find('.tls__empty').exists()).toBe(true)
    wrapper.unmount()
  })
})

describe('TimelineEventSidebar grouping', () => {
  it('has no group headings until grouped', () => {
    const wrapper = mountList()
    expect(headings(wrapper)).toEqual([])
    wrapper.unmount()
  })

  it('groups by lane in lane order with the no-lane group last', async () => {
    const wrapper = mountList()
    await pick(wrapper, 0, '依軌道')
    expect(headings(wrapper)).toEqual(['主線', '林默', '未分軌 No lane'])
    expect(titles(wrapper)).toEqual(['Delta', 'Beta', 'alpha', 'Gamma'])
    wrapper.unmount()
  })

  it('groups by source in a fixed order, leaving out empty sources', async () => {
    const wrapper = mountList()
    await pick(wrapper, 0, '依來源')
    expect(headings(wrapper)).toEqual(['覆寫 Overridden', '繼承 Inherited', '專案 Project'])
    wrapper.unmount()
  })

  it('shows the plain source group outside a project with a group', async () => {
    const wrapper = mountList({ projectScope: false })
    await pick(wrapper, 0, '依來源')
    expect(headings(wrapper)).toEqual(['覆寫 Overridden', '繼承 Inherited', '無來源 No source'])
    wrapper.unmount()
  })

  it('returns to one list when grouping is turned off', async () => {
    const wrapper = mountList()
    await pick(wrapper, 0, '依軌道')
    await pick(wrapper, 0, '不分組')
    expect(headings(wrapper)).toEqual([])
    wrapper.unmount()
  })
})

describe('TimelineEventSidebar sorting', () => {
  it('sorts by title, ignoring case', async () => {
    const wrapper = mountList()
    await pick(wrapper, 1, '標題')
    expect(titles(wrapper)).toEqual(['alpha', 'Beta', 'Delta', 'Gamma'])
    wrapper.unmount()
  })

  it('sorts by lane order, then by date', async () => {
    const wrapper = mountList()
    await pick(wrapper, 1, '軌道')
    expect(titles(wrapper)).toEqual(['Delta', 'Beta', 'alpha', 'Gamma'])
    wrapper.unmount()
  })
})

describe('TimelineEventSidebar filters', () => {
  it('filters by title text, ignoring case', async () => {
    const wrapper = mountList()
    await wrapper.find('input[type="search"]').setValue('ALP')
    expect(titles(wrapper)).toEqual(['alpha'])
    wrapper.unmount()
  })

  it('filters by lane, including the no-lane choice', async () => {
    const wrapper = mountList()
    await wrapper.find('select[aria-label^="篩選軌道"]').setValue('l1')
    expect(titles(wrapper)).toEqual(['Delta', 'Beta'])
    await wrapper.find('select[aria-label^="篩選軌道"]').setValue('__none')
    expect(titles(wrapper)).toEqual(['Gamma'])
    wrapper.unmount()
  })

  it('filters by source', async () => {
    const wrapper = mountList()
    await wrapper.find('select[aria-label^="篩選來源"]').setValue('overridden')
    expect(titles(wrapper)).toEqual(['Delta'])
    wrapper.unmount()
  })

  it('filters by schedule', async () => {
    const wrapper = mountList()
    await wrapper.find('select[aria-label^="篩選排程"]').setValue('unscheduled')
    expect(titles(wrapper)).toEqual(['Gamma'])
    await wrapper.find('select[aria-label^="篩選排程"]').setValue('scheduled')
    expect(titles(wrapper)).toEqual(['alpha', 'Delta', 'Beta'])
    wrapper.unmount()
  })
})

describe('TimelineEventSidebar spacing', () => {
  it('keeps the panel edge inset by space-3 so the title is not flush', () => {
    expect(declarations('.tls')).toMatch(/padding: var\(--space-3\)/)
  })

  it('makes every filter control fill the inset width', () => {
    expect(declarations('.tls__filters .nl-input')).toMatch(/width: 100%/)
  })

  it('gives the scrolling list room for the 2px focus ring so it is not clipped', () => {
    expect(declarations('.tls__body')).toMatch(/padding: var\(--space-1\)/)
    expect(declarations('.tls__body')).toMatch(/margin: calc\(var\(--space-1\) \* -1\)/)
  })
})
