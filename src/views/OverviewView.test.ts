import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getManuscriptBookWordCount } from '@/api/manuscript'
import { getTypeCounts, listEntrySummaries } from '@/api/summary'
import { listEvents, listRelationsForEntry } from '@/api/timeline'
import { listTypes } from '@/api/world'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import OverviewView from './OverviewView.vue'

vi.mock('@/api/manuscript')
vi.mock('@/api/summary')
vi.mock('@/api/timeline')
vi.mock('@/api/world')

function type(id: string, name: string, shape = 'circle') {
  return { entryType: { id, name, color: 'entity-character', shape, sort: 0 }, source: 'own' as const }
}

function mountView(kind: 'project' | 'group') {
  const session = useSessionStore()
  session.info = {
    kind,
    path: `/x/${kind}`,
    id: 'id',
    name: 'Name',
    groupStatus: null,
    groupId: null,
    groupFolder: null,
  }
  return mount(OverviewView, { attachTo: document.body })
}

function valueOf(wrapper: VueWrapper, name: string): string | undefined {
  return wrapper
    .findAll('li.tile')
    .find((tile) => tile.text().startsWith(name))
    ?.find('.num')
    .text()
}

function tileNames(wrapper: VueWrapper): string[] {
  return wrapper.findAll('li.tile').map((tile) => tile.text())
}

describe('OverviewView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(listTypes).mockResolvedValue([type('t1', '角色'), type('t2', '地點', 'diamond')])
    vi.mocked(getTypeCounts).mockResolvedValue([
      { typeId: 't1', count: 3, inherited: 1 },
    ])
    vi.mocked(listEntrySummaries).mockResolvedValue([{ id: 'e1' }, { id: 'e2' }] as never)
    vi.mocked(listRelationsForEntry).mockImplementation(async (id: string) =>
      (id === 'e1' ? [{ id: 'r1' }, { id: 'r2' }] : [{ id: 'r1' }]) as never,
    )
    vi.mocked(listEvents).mockResolvedValue([{ id: 'v1' }, { id: 'v2' }] as never)
    vi.mocked(getManuscriptBookWordCount).mockResolvedValue(1234)
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.clearAllMocks()
  })

  it('renders project totals, deduplicated relations, events, words and per-type counts', async () => {
    const wrapper = mountView('project')
    await flushPromises()

    expect(wrapper.find('h1').text()).toContain('概覽')
    expect(valueOf(wrapper, '條目')).toBe('3')
    expect(valueOf(wrapper, '關係')).toBe('2')
    expect(valueOf(wrapper, '事件')).toBe('2')
    expect(valueOf(wrapper, '總字數')).toBe('1234')
    expect(valueOf(wrapper, '角色')).toBe('3')
    expect(valueOf(wrapper, '地點')).toBe('0')
    expect(wrapper.find('svg[aria-hidden="true"]').exists()).toBe(true)
  })

  it('shows only the counts that apply to a group window', async () => {
    const wrapper = mountView('group')
    await flushPromises()

    expect(wrapper.find('h1').text()).toContain('群組概覽')
    expect(getManuscriptBookWordCount).not.toHaveBeenCalled()
    expect(tileNames(wrapper).some((text) => text.startsWith('總字數'))).toBe(false)
    expect(valueOf(wrapper, '條目')).toBe('3')
    expect(valueOf(wrapper, '關係')).toBe('2')
    expect(valueOf(wrapper, '事件')).toBe('2')
  })

  it('shows plain-text guidance when there are no entries', async () => {
    vi.mocked(getTypeCounts).mockResolvedValue([])
    vi.mocked(listEntrySummaries).mockResolvedValue([])
    vi.mocked(listRelationsForEntry).mockResolvedValue([])
    vi.mocked(listEvents).mockResolvedValue([])
    vi.mocked(getManuscriptBookWordCount).mockResolvedValue(0)

    const wrapper = mountView('project')
    await flushPromises()

    expect(wrapper.text()).toContain('尚無條目')
    expect(valueOf(wrapper, '條目')).toBe('0')
  })

  it('shows a loading line until the counts arrive', async () => {
    vi.mocked(listTypes).mockReturnValue(new Promise(() => {}))

    const wrapper = mountView('project')
    await flushPromises()

    expect(wrapper.text()).toContain('載入中')
    expect(wrapper.findAll('li.tile')).toHaveLength(0)
  })

  it('reports a failed read through the toast and renders no tiles', async () => {
    vi.mocked(listEvents).mockRejectedValue(new Error('boom'))

    const wrapper = mountView('project')
    await flushPromises()

    const toast = useToastStore()
    expect(toast.current?.kind).toBe('error')
    expect(wrapper.findAll('li.tile')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('載入中')
  })
})
