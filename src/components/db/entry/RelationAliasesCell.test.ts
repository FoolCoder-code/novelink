import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Relation } from '@/api/timeline'
import type { RelRow } from './relationRows'
import RelationAliasesCell from './RelationAliasesCell.vue'

function rowWith(relation: Partial<Relation>, overrides: Partial<RelRow> = {}): RelRow {
  const full: Relation = { id: 'r1', sourceEntryId: 'me', targetEntryId: 'other', kind: '隸屬', createdAt: 1, bidirectional: true, aliasesEnabled: true, ...relation }
  return { relation: full, ownSide: 'source', ownValues: [], otherValues: [], direction: 'out', otherId: 'other', editable: false, ...overrides }
}

function mountCell(row: RelRow) {
  return mount(RelationAliasesCell, { props: { row, entryId: 'me', otherName: '灰港商會' } })
}

describe('RelationAliasesCell', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('shows an aliases switch named for the kind and the other entry', () => {
    const wrapper = mountCell(rowWith({ aliasesEnabled: true }))
    const toggle = wrapper.find('[data-testid="aliases-switch"]')
    expect(toggle.attributes('role')).toBe('switch')
    expect((toggle.element as HTMLInputElement).checked).toBe(true)
    expect(toggle.attributes('aria-label')).toContain('隸屬 · 灰港商會')
  })

  it('emits toggle when the switch is pressed', async () => {
    const wrapper = mountCell(rowWith({}))
    const toggle = wrapper.find('[data-testid="aliases-switch"]')
    await toggle.setValue(!(toggle.element as HTMLInputElement).checked)
    expect(wrapper.emitted('toggle')).toHaveLength(1)
  })

  it('shows an X with no switch on the source end of a one-way relation', () => {
    const wrapper = mountCell(rowWith({ bidirectional: false, sourceEntryId: 'me' }))
    expect(wrapper.find('[data-testid="aliases-switch"]').exists()).toBe(false)
    expect(wrapper.find('.rt__no-aliases').attributes('role')).toBe('img')
  })

  it('shows only the cell when the relation is locked', () => {
    const wrapper = mountCell(rowWith({ origin: 'group', bidirectional: true }, { editable: false }))
    expect(wrapper.find('[data-testid="aliases-switch"]').exists()).toBe(false)
    expect(wrapper.find('.rt__no-aliases').exists()).toBe(false)
    expect(wrapper.element.tagName).toBe('TD')
  })
})
