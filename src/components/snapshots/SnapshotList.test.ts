import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { SnapshotSummary } from '@/api/snapshots'
import SnapshotList from './SnapshotList.vue'

const at = (day: number, hour: number, minute: number) => new Date(2026, 9, day, hour, minute).getTime()

const A: SnapshotSummary = { id: 'a', sceneId: 's', createdAt: at(17, 9, 30), wordCount: 100, wordCountDelta: 0, merged: false, manual: false }
const B: SnapshotSummary = { id: 'b', sceneId: 's', createdAt: at(18, 18, 2), wordCount: 140, wordCountDelta: 42, merged: true, manual: false }
const C: SnapshotSummary = { id: 'c', sceneId: 's', createdAt: at(18, 21, 40), wordCount: 118, wordCountDelta: -18, merged: false, manual: true }
const NEWEST_FIRST = [C, B, A]

function mountList(props: { picked?: [string | null, string | null]; selectedId?: string | null; items?: SnapshotSummary[] } = {}) {
  return mount(SnapshotList, {
    props: { items: props.items ?? NEWEST_FIRST, picked: props.picked ?? [null, null], selectedId: props.selectedId ?? null },
  })
}

const checkbox = (w: ReturnType<typeof mountList>, time: string) => w.get(`input[aria-label$="${time}"]`)

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('SnapshotList', () => {
  it('renders one row per snapshot, newest first, with time and tags', () => {
    const rows = mountList().findAll('.snap-item')
    expect(rows).toHaveLength(3)
    expect(rows[0].get('time').attributes('datetime')).toBe(new Date(at(18, 21, 40)).toISOString())
    expect(rows[0].get('time').text()).toBe('10-18 21:40')
    expect(rows[0].text()).toContain('手動')
    expect(rows[1].text()).toContain('已合併')
    expect(rows[2].text()).not.toContain('已合併')
  })

  it('shows the word count delta signed, with a real minus sign', () => {
    const rows = mountList().findAll('.snap-item__meta').map((m) => m.text())
    expect(rows[0]).toContain('−18')
    expect(rows[1]).toContain('+42')
    expect(rows[0]).toContain('相對上一份')
  })

  it('has no restore button', () => {
    expect(mountList().find('button:not(.snap-item__select)').exists()).toBe(false)
  })

  it('outlines only the selected row', () => {
    const rows = mountList({ selectedId: 'b' }).findAll('.snap-item')
    expect(rows.map((r) => r.attributes('aria-current'))).toEqual([undefined, 'true', undefined])
  })

  it('emits select with the id of the row the user activates', async () => {
    const w = mountList()
    await w.findAll('.snap-item__select')[1].trigger('click')
    expect(w.emitted('select')).toEqual([['b']])
  })

  it('labels each checkbox with the compare name and its time', () => {
    const w = mountList()
    expect(checkbox(w, '10-18 21:40').attributes('aria-label')).toBe('比較 Compare 10-18 21:40')
  })

  it('picks the first snapshot as the only pick, in the older slot', async () => {
    const w = mountList()
    await checkbox(w, '10-18 18:02').setValue(true)
    expect(w.emitted('update:picked')).toEqual([[['b', null]]])
  })

  it('orders two picks by time, older first', async () => {
    const w = mountList({ picked: ['b', null] })
    await checkbox(w, '10-17 09:30').setValue(true)
    expect(w.emitted('update:picked')).toEqual([[['a', 'b']]])
  })

  it('unticking a pick clears only its own slot', async () => {
    const w = mountList({ picked: ['a', 'b'] })
    await checkbox(w, '10-17 09:30').setValue(false)
    expect(w.emitted('update:picked')).toEqual([[[null, 'b']]])
  })

  it('replaces the earliest pick when a third is chosen', async () => {
    const w = mountList({ picked: ['a', 'b'] })
    await checkbox(w, '10-18 21:40').setValue(true)
    expect(w.emitted('update:picked')).toEqual([[['b', 'c']]])
  })

  it('treats the earlier click as the earliest pick after a parent update', async () => {
    const w = mountList()
    await checkbox(w, '10-17 09:30').setValue(true)
    await w.setProps({ picked: ['a', null] })
    await checkbox(w, '10-18 18:02').setValue(true)
    await w.setProps({ picked: ['a', 'b'] })
    await checkbox(w, '10-18 21:40').setValue(true)
    expect(w.emitted('update:picked')?.at(-1)).toEqual([['b', 'c']])
  })

  it('shows a short empty state with no button', () => {
    const w = mountList({ items: [] })
    expect(w.findAll('.snap-item')).toHaveLength(0)
    expect(w.text()).toContain('尚無快照')
    expect(w.find('button').exists()).toBe(false)
  })
})
