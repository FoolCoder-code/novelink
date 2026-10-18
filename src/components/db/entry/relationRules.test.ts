import { describe, expect, it } from 'vitest'
import type { Relation } from '@/api/timeline'
import type { RelRow } from './relationRows'
import { editedOnOtherPage, holdsNoAliases, isEditable, isGroupRow, isLocked, isOneWaySource } from './relationRules'

function rowWith(relation: Partial<Relation>, overrides: Partial<RelRow> = {}): RelRow {
  const full: Relation = { id: 'r1', sourceEntryId: 'me', targetEntryId: 'other', kind: '隸屬', createdAt: 1, bidirectional: false, aliasesEnabled: true, ...relation }
  return { relation: full, ownSide: 'source', ownValues: [], otherValues: [], direction: 'out', otherId: 'other', editable: false, ...overrides }
}

describe('relation row rules', () => {
  it('treats only group-origin relations as group rows', () => {
    expect(isGroupRow(rowWith({ origin: 'group' }))).toBe(true)
    expect(isGroupRow(rowWith({ origin: 'own' }))).toBe(false)
    expect(isGroupRow(rowWith({}))).toBe(false)
  })

  it('locks a group relation unless the backend marks it editable', () => {
    expect(isLocked(rowWith({ origin: 'group' }, { editable: false }))).toBe(true)
    expect(isLocked(rowWith({ origin: 'group' }, { editable: true }))).toBe(false)
    expect(isLocked(rowWith({ origin: 'own' }, { editable: false }))).toBe(false)
  })

  it('edits only rows where this entry holds a side and the row is not locked', () => {
    expect(isEditable(rowWith({}, { ownSide: 'target' }))).toBe(true)
    expect(isEditable(rowWith({}, { ownSide: null }))).toBe(false)
    expect(isEditable(rowWith({ origin: 'group' }, { ownSide: 'source', editable: false }))).toBe(false)
  })

  it('marks a one-way relation from this entry as a one-way source', () => {
    expect(isOneWaySource(rowWith({ sourceEntryId: 'me' }), 'me')).toBe(true)
    expect(isOneWaySource(rowWith({ sourceEntryId: 'me', bidirectional: true, aliasesEnabled: true }), 'me')).toBe(false)
    expect(isOneWaySource(rowWith({ sourceEntryId: 'other' }), 'me')).toBe(false)
    expect(isOneWaySource(rowWith({ sourceEntryId: 'me', origin: 'group' }), 'me')).toBe(false)
  })

  it('edits a value on the other page for a two-way relation or one this entry points from', () => {
    expect(editedOnOtherPage(rowWith({ sourceEntryId: 'other', bidirectional: true, aliasesEnabled: true }), 'me')).toBe(true)
    expect(editedOnOtherPage(rowWith({ sourceEntryId: 'me' }), 'me')).toBe(true)
    expect(editedOnOtherPage(rowWith({ sourceEntryId: 'other' }), 'me')).toBe(false)
    expect(editedOnOtherPage(rowWith({ sourceEntryId: 'me', origin: 'group' }), 'me')).toBe(false)
  })
})

describe('holdsNoAliases', () => {
  it('is true only for the source end of a one-way relation', () => {
    expect(holdsNoAliases(rowWith({ sourceEntryId: 'me', targetEntryId: 'other' }), 'me')).toBe(true)
    expect(holdsNoAliases(rowWith({ sourceEntryId: 'other', targetEntryId: 'me' }), 'me')).toBe(false)
    expect(holdsNoAliases(rowWith({ sourceEntryId: 'me', bidirectional: true }), 'me')).toBe(false)
    expect(holdsNoAliases(rowWith({ sourceEntryId: 'me', origin: 'group' }), 'me')).toBe(true)
  })
})
