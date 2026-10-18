import { createPinia } from 'pinia'
import { mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import type { Appearance } from '@/api/manuscript'
import type { EffectiveType } from '@/api/world'
import ViewBar from '@/components/db/ViewBar.vue'
import SceneAppearances from './SceneAppearances.vue'

const types: EffectiveType[] = [
  { entryType: { id: 't-char', name: '角色', color: 'ember', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source: 'own' },
  { entryType: { id: 't-place', name: '地點', color: 'jade', shape: 'diamond', sort: 1, systemKey: null, undeletable: false }, source: 'own' },
]

const rows: Appearance[] = [
  { entryId: 'e1', count: 1, name: '沈舟', typeId: 't-char' },
  { entryId: 'e2', count: 6, name: '林默', typeId: 't-char' },
  { entryId: 'e3', count: 1, name: '灰港', typeId: 't-place' },
]

let wrapper: VueWrapper | null = null

function mountList(props: { rows: Appearance[] | null; selectedId?: string | null }) {
  wrapper = mount(SceneAppearances, {
    props: { types, selectedId: null, ...props },
    global: { plugins: [createPinia()] },
    attachTo: document.body,
  })
  return wrapper
}

function rowButtons(w: VueWrapper) {
  return w.findAll('.nl-aside__row')
}

function focusRow(buttons: DOMWrapper<Element>[], index: number) {
  const element = buttons[index].element as HTMLElement
  element.focus()
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('SceneAppearances grouping', () => {
  it('shows the scene total and one header per type with its entry count', () => {
    const w = mountList({ rows })
    expect(w.find('.nl-aside__count').text()).toBe('3')
    const titles = w.findAll('.nl-aside__group-title').map((t) => t.text())
    expect(titles[0]).toContain('角色 · 2')
    expect(titles[1]).toContain('地點 · 1')
  })

  it('lists each entry with its mono count, most mentioned first inside a type', () => {
    const w = mountList({ rows })
    const names = w.findAll('.nl-aside__row-name').map((n) => n.text())
    expect(names).toEqual(['林默', '沈舟', '灰港'])
    expect(w.findAll('.nl-aside__mono').map((n) => n.text())).toContain('×6')
  })

  it('applies the count sort and the type filter from the ViewBar', async () => {
    const w = mountList({ rows })
    const bar = w.findComponent(ViewBar)
    bar.vm.$emit('update:sort', 'count-asc')
    await w.vm.$nextTick()
    expect(w.findAll('.nl-aside__row-name').map((n) => n.text())).toEqual(['沈舟', '林默', '灰港'])

    bar.vm.$emit('update:group', 't-place')
    await w.vm.$nextTick()
    expect(w.findAll('.nl-aside__row-name').map((n) => n.text())).toEqual(['灰港'])
    expect(w.findAll('.nl-aside__group-title')).toHaveLength(1)
  })

  it('renders the table view with type and count columns', async () => {
    const w = mountList({ rows })
    w.findComponent(ViewBar).vm.$emit('update:view', 'table')
    await w.vm.$nextTick()
    expect(w.find('table').exists()).toBe(true)
    expect(w.findAll('tbody tr')).toHaveLength(3)
    expect(w.findAll('tbody tr')[0].text()).toContain('角色')
  })
})

describe('SceneAppearances selection', () => {
  it('emits the entry id when a row is clicked and marks the selected row', async () => {
    const w = mountList({ rows, selectedId: 'e2' })
    const current = w.find('.nl-aside__row[aria-current="true"]')
    expect(current.text()).toContain('林默')

    await rowButtons(w)[2].trigger('click')
    expect(w.emitted('select')).toEqual([['e3']])
  })

  it('moves focus with the arrow, Home and End keys', async () => {
    const w = mountList({ rows })
    const buttons = rowButtons(w)
    focusRow(buttons, 0)

    await buttons[0].trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(buttons[1].element)

    await buttons[1].trigger('keydown', { key: 'End' })
    expect(document.activeElement).toBe(buttons[2].element)

    await buttons[2].trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(buttons[1].element)

    await buttons[1].trigger('keydown', { key: 'Home' })
    expect(document.activeElement).toBe(buttons[0].element)
  })

  it('stops at the ends of the list', async () => {
    const w = mountList({ rows })
    const buttons = rowButtons(w)
    focusRow(buttons, 0)
    await buttons[0].trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(buttons[0].element)
    focusRow(buttons, 2)
    await buttons[2].trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(buttons[2].element)
  })

  it('selects the focused entry on Enter', async () => {
    const w = mountList({ rows })
    await rowButtons(w)[1].trigger('keydown.enter')
    expect(w.emitted('select')).toEqual([['e1']])
  })
})

describe('SceneAppearances empty and loading states', () => {
  it('shows the plain empty sentence and no ViewBar when the scene has no entries', () => {
    const w = mountList({ rows: [] })
    expect(w.text()).toContain('這個場景還沒有引用條目')
    expect(w.findComponent(ViewBar).exists()).toBe(false)
    expect(w.findAll('button')).toHaveLength(0)
  })

  it('renders nothing below the heading while the rows are loading', () => {
    const w = mountList({ rows: null })
    expect(w.find('.nl-aside__row').exists()).toBe(false)
    expect(w.text()).not.toContain('這個場景還沒有引用條目')
  })
})
