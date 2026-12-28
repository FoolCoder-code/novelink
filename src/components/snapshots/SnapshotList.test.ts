import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { SnapshotSummary } from '@/api/snapshots'
import { useDateFormatStore } from '@/stores/dateFormat'
import SnapshotList from './SnapshotList.vue'

const at = (day: number, hour: number, minute: number) => new Date(2026, 9, day, hour, minute).getTime()

const A: SnapshotSummary = { id: 'a', sceneId: 's', createdAt: at(17, 9, 30), wordCount: 100, wordCountDelta: 0, merged: false, manual: false }
const B: SnapshotSummary = { id: 'b', sceneId: 's', createdAt: at(18, 18, 2), wordCount: 140, wordCountDelta: 42, merged: true, manual: false }
const C: SnapshotSummary = { id: 'c', sceneId: 's', createdAt: at(18, 21, 40), wordCount: 118, wordCountDelta: -18, merged: false, manual: true }
const NEWEST_FIRST = [C, B, A]

function mountList(props: { selectedId?: string | null; items?: SnapshotSummary[] } = {}) {
  return mount(SnapshotList, {
    props: { items: props.items ?? NEWEST_FIRST, selectedId: props.selectedId ?? null },
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('SnapshotList', () => {
  it('renders one row per snapshot, newest first, with time and tags', () => {
    const rows = mountList().findAll('.snap-item')
    expect(rows).toHaveLength(3)
    expect(rows[0].get('time').attributes('datetime')).toBe(new Date(at(18, 21, 40)).toISOString())
    expect(rows[0].get('time').text()).toBe('2026/10/18 21:40')
    expect(rows[0].text()).toContain('手動')
    expect(rows[1].text()).toContain('已合併')
    expect(rows[2].text()).not.toContain('已合併')
  })

  it('names each snapshot in the chosen date format', async () => {
    const list = mountList()
    useDateFormatStore().format = 'dd/MM/yyyy'
    await list.vm.$nextTick()
    expect(list.findAll('time')[0].text()).toBe('18/10/2026 21:40')
  })

  it('shows the word count delta signed, with a real minus sign', () => {
    const rows = mountList().findAll('.snap-item__meta').map((m) => m.text())
    expect(rows[0]).toContain('−18')
    expect(rows[1]).toContain('+42')
    expect(rows[0]).toContain('相對上一份')
  })

  it('adds the seconds only where two share a minute', () => {
    const twin = { ...C, id: 'd', createdAt: C.createdAt + 7000 }
    const times = mountList({ items: [twin, C, B] }).findAll('time').map((t) => t.text())
    expect(times).toEqual(['2026/10/18 21:40:07', '2026/10/18 21:40:00', '2026/10/18 18:02'])
  })

  it('marks only the selected row', () => {
    const rows = mountList({ selectedId: 'b' }).findAll('.snap-item')
    expect(rows.map((r) => r.attributes('aria-current'))).toEqual([undefined, 'true', undefined])
  })

  it('emits select with the id of the row the user activates', async () => {
    const w = mountList()
    await w.findAll('.snap-item')[1].trigger('click')
    expect(w.emitted('select')).toEqual([['b']])
  })

  it('shows a short empty state with no button', () => {
    const w = mountList({ items: [] })
    expect(w.findAll('.snap-item')).toHaveLength(0)
    expect(w.text()).toContain('尚無快照')
    expect(w.find('button').exists()).toBe(false)
  })
})
