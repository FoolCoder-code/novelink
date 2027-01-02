import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getManuscriptBookWordCount,
  getManuscriptLastEdits,
  getManuscriptTree,
  getManuscriptWordCounts,
} from '@/api/manuscript'
import { countRelations, getOverviewAttention, getTypeCounts, listEntrySummaries } from '@/api/summary'
import { listEvents } from '@/api/timeline'
import { listTypes } from '@/api/world'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import OverviewView from './OverviewView.vue'

const push = vi.hoisted(() => vi.fn())

vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/api/manuscript')
vi.mock('@/api/summary')
vi.mock('@/api/timeline')
vi.mock('@/api/world')

const NOW = 1_700_000_000_000
const MINUTE = 60_000

function type(id: string, name: string, color: string, shape: string) {
  return { entryType: { id, name, color, shape, sort: 0, systemKey: null, undeletable: false }, source: 'own' as const }
}

function summary(id: string, name: string, typeId: string, updatedAt: number, source = 'own') {
  return { id, name, typeId, handle: id, source, updatedAt, createdAt: 0 }
}

function mountView(kind: 'project' | 'group') {
  const session = useSessionStore()
  session.info = {
    kind,
    path: `/x/${kind}`,
    id: 'id',
    name: '灰港之夜',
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

describe('OverviewView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    vi.mocked(listTypes).mockResolvedValue([
      type('t1', '角色', 'entity-character', 'circle'),
      type('t2', '地點', 'entity-location', 'diamond'),
    ])
    vi.mocked(getTypeCounts).mockResolvedValue([
      { typeId: 't1', count: 3, inherited: 0 },
      { typeId: 't2', count: 1, inherited: 0 },
    ])
    vi.mocked(listEntrySummaries).mockResolvedValue([
      summary('e2', 'Port', 't2', NOW - 120 * MINUTE, 'group'),
      summary('e1', 'Gray', 't1', NOW - 12 * MINUTE),
    ] as never)
    vi.mocked(countRelations).mockResolvedValue(2)
    vi.mocked(listEvents).mockResolvedValue([{ id: 'v1' }, { id: 'v2' }] as never)
    vi.mocked(getOverviewAttention).mockResolvedValue({
      isolatedEntries: [{ id: 'x1', name: 'Lone', handle: 'Lone', typeId: 't1', source: 'own' }],
      charactersOutsideEvents: [],
    })
    vi.mocked(getManuscriptBookWordCount).mockResolvedValue({ words: 1234, all: 1400 })
    vi.mocked(getManuscriptTree).mockResolvedValue([
      { id: 'v0', parentId: null, kind: 'volume', title: '卷一', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
      { id: 'c1', parentId: 'v0', kind: 'chapter', title: '第 1 章', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
    ] as never)
    vi.mocked(getManuscriptWordCounts).mockResolvedValue({
      v0: { words: 4120, all: 4500 },
      c1: { words: 4120, all: 4500 },
    })
    vi.mocked(getManuscriptLastEdits).mockResolvedValue({})
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('shows the project name, the stat tiles and the isolated count', async () => {
    const wrapper = mountView('project')
    await flushPromises()

    expect(wrapper.find('h1').text()).toBe('灰港之夜')
    expect(valueOf(wrapper, '全書字數')).toBe('1,234')
    expect(valueOf(wrapper, '條目')).toBe('4')
    expect(valueOf(wrapper, '關係')).toBe('2')
    expect(valueOf(wrapper, '事件')).toBe('2')
    expect(wrapper.text()).toContain('平均每條目')
    expect(wrapper.text()).toContain('2 類型 · 孤立 1')
  })

  it('opens project settings and continues at the last scene that has words', async () => {
    vi.mocked(getManuscriptTree).mockResolvedValue([
      { id: 'c1', parentId: null, kind: 'chapter', title: '第 1 章', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
      { id: 's1', parentId: 'c1', kind: 'scene', title: '場景 1.1', bodyJson: null, wordCount: 5, wordCountAll: 5, sort: 0 },
      { id: 's2', parentId: 'c1', kind: 'scene', title: '場景 1.2', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
    ] as never)
    const wrapper = mountView('project')
    await flushPromises()

    const buttons = wrapper.findAll('.head button')
    expect(buttons).toHaveLength(2)
    expect(buttons[0]!.text()).toContain('專案設定')
    expect(buttons[1]!.text()).toContain('繼續寫作')
    expect(buttons[1]!.text()).toContain('場景 1.1')
    await buttons[0]!.trigger('click')
    await buttons[1]!.trigger('click')
    expect(push.mock.calls).toEqual([['/settings/project'], ['/write/s1']])
  })

  it('lists chapters by last edit and opens a chapter or an entry on click', async () => {
    vi.mocked(getManuscriptTree).mockResolvedValue([
      { id: 'c1', parentId: null, kind: 'chapter', title: '第 1 章', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 0 },
      { id: 'c2', parentId: null, kind: 'chapter', title: '第 2 章', bodyJson: null, wordCount: 0, wordCountAll: 0, sort: 1 },
      { id: 's1', parentId: 'c1', kind: 'scene', title: '場景 1.1', bodyJson: null, wordCount: 1, wordCountAll: 1, sort: 0 },
      { id: 's2', parentId: 'c2', kind: 'scene', title: '場景 2.1', bodyJson: null, wordCount: 1, wordCountAll: 1, sort: 0 },
    ] as never)
    vi.mocked(getManuscriptLastEdits).mockResolvedValue({ s1: NOW - 60 * MINUTE, s2: NOW - MINUTE })
    const wrapper = mountView('project')
    await flushPromises()

    const chapterRows = wrapper.findAll('[aria-labelledby="overview-chapters"] .nl-item')
    expect(chapterRows.map((row) => row.text())).toEqual([expect.stringContaining('第 2 章'), expect.stringContaining('第 1 章')])
    await chapterRows[0]!.trigger('click')
    await wrapper.find('[aria-labelledby="overview-recent"] .nl-item').trigger('click')
    expect(push.mock.calls).toEqual([['/write/s2'], ['/db/t1/e1']])
  })

  it('offers group settings and no continue button in a group window', async () => {
    const wrapper = mountView('group')
    await flushPromises()

    expect(wrapper.findAll('.head button')).toHaveLength(1)
    expect(wrapper.find('.head button').text()).toContain('群組設定')
    await wrapper.find('.head button').trigger('click')
    expect(push).toHaveBeenCalledWith('/group/settings')
  })

  it('shares each type bar of the total entry count and keeps mono counts', async () => {
    const wrapper = mountView('project')
    await flushPromises()

    const rows = wrapper.findAll('.type-row')
    expect(rows.map((row) => row.find('.type-name').text())).toEqual(['角色', '地點'])
    expect(rows[0].find('.bar-fill').attributes('style')).toContain('width: 75%')
    expect(rows[1].find('.bar-fill').attributes('style')).toContain('width: 25%')
    expect(rows[0].find('.bar-fill').attributes('style')).toContain('var(--entity-character)')
    expect(rows[0].find('.num').text()).toBe('3')
  })

  it('lists chapters with plain word counts and no progress bars', async () => {
    const wrapper = mountView('project')
    await flushPromises()

    const chapters = wrapper.find('#overview-chapters').element.parentElement!
    expect(chapters.textContent).toContain('第 1 章')
    expect(chapters.textContent).toContain('4,120')
    expect(chapters.querySelector('.bar, progress, [role="progressbar"]')).toBeNull()
  })

  it('omits the chapter card when the manuscript has no chapters', async () => {
    vi.mocked(getManuscriptTree).mockResolvedValue([])

    const wrapper = mountView('project')
    await flushPromises()

    expect(wrapper.find('#overview-chapters').exists()).toBe(false)
    expect(wrapper.find('#overview-recent').exists()).toBe(true)
  })

  it('shows the most recently edited entries with their age and source', async () => {
    const wrapper = mountView('project')
    await flushPromises()

    const rows = wrapper.find('#overview-recent').element.parentElement!.querySelectorAll('.nl-item')
    expect(rows[0].textContent).toContain('Gray')
    expect(rows[0].textContent).toContain('12 分鐘前')
    expect(rows[1].textContent).toContain('Port')
    expect(rows[1].textContent).toContain('2 小時前')
    expect(rows[1].textContent).toContain('群組')
  })

  it('shows isolated entries as a count with a collapsed list', async () => {
    const wrapper = mountView('project')
    await flushPromises()

    const details = wrapper.find('#overview-attention').element.parentElement!.querySelector('details')!
    expect(details.querySelector('summary')!.textContent).toContain('1')
    expect(details.querySelector('summary')!.textContent).toContain('孤立條目')
    expect(details.textContent).toContain('Lone')
    const unplaced = wrapper.findAll('.attention')[1]
    expect(unplaced.find('.num').text()).toBe('0')
    expect(unplaced.text()).toContain('未出現在任何事件的角色')
  })

  it('shows only the counts that apply to a group window', async () => {
    const wrapper = mountView('group')
    await flushPromises()

    expect(wrapper.find('h1').text()).toBe('灰港之夜')
    expect(wrapper.text()).toContain('群組')
    expect(getManuscriptBookWordCount).not.toHaveBeenCalled()
    expect(getManuscriptTree).not.toHaveBeenCalled()
    expect(wrapper.find('#overview-chapters').exists()).toBe(false)
    expect(valueOf(wrapper, '全書字數')).toBeUndefined()
    expect(valueOf(wrapper, '條目')).toBe('4')
    expect(valueOf(wrapper, '關係')).toBe('2')
  })

  it('shows plain-text guidance when there are no entries', async () => {
    vi.mocked(getTypeCounts).mockResolvedValue([])
    vi.mocked(listEntrySummaries).mockResolvedValue([])
    vi.mocked(countRelations).mockResolvedValue(0)
    vi.mocked(listEvents).mockResolvedValue([])
    vi.mocked(getOverviewAttention).mockResolvedValue({
      isolatedEntries: [],
      charactersOutsideEvents: [],
    })

    const wrapper = mountView('project')
    await flushPromises()

    expect(wrapper.text()).toContain('尚無條目')
    expect(valueOf(wrapper, '條目')).toBe('0')
    expect(wrapper.text()).toContain('平均每條目')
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

  it('uses one count | text | chevron grid for expanded and empty rows', async () => {
    const wrapper = mountView('project')
    await flushPromises()

    expect(wrapper.find('.attention summary').classes()).toContain('attention-row')
    expect(wrapper.findAll('.attention')[1].find('p').classes()).toContain('attention-row')
    expect(readRule('.attention-row')).toMatch(/grid-template-columns:\s*32px minmax\(0,\s*1fr\) 16px/)
    expect(readRule('.attention-row')).toMatch(/text-align:\s*start/)
    expect(readRule('.num')).toMatch(/justify-self:\s*start/)
  })
})

describe('overview layout', () => {
  it('keeps card content inside its card and gives the cards room for their values', () => {
    expect(readRule('.tile, .card')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/)
    expect(readRule('.types, .list')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/)
    expect(readRule('.row')).toMatch(/minmax\(340px,\s*1fr\)/)
  })

  it('lets a row value use the room its short name leaves', () => {
    expect(readRule('.links :deep(.nl-item__end)')).toMatch(/max-width:\s*none/)
  })

  it('stretches the stat tiles across the row instead of leaving empty tracks', () => {
    expect(readRule('.tiles')).toMatch(/repeat\(auto-fit,/)
  })
})

function readRule(selector: string): string {
  const css = readFileSync(resolve(process.cwd(), 'src/views/OverviewView.vue'), 'utf8')
  const start = css.indexOf(`${selector} {`)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}
