import { describe, expect, it } from 'vitest'
import type { EntryName } from '@/api/summary'
import type { Relation, RelationAlias, RelationEnds } from '@/api/timeline'
import { formatMention } from '@/db/mention'
import { aliasMention, buildRelRows, type RelRow } from './relationRows'

function relation(overrides: Partial<Relation> = {}): Relation {
  return { id: 'r1', sourceEntryId: 'me', targetEntryId: 'other', kind: '隸屬', createdAt: 1, bidirectional: false, aliasesEnabled: true, ...overrides }
}

function alias(side: RelationAlias['side'], text: string, id = `${side}-${text}`): RelationAlias {
  return { id, relationId: 'r1', text, sort: 0, side }
}

const names: Record<string, EntryName> = {
  me: { id: 'me', name: '我', handle: 'me', typeId: 't', source: 'own' },
  other: { id: 'other', name: '他', handle: 'other', typeId: 't', source: 'own' },
}

function row(overrides: Partial<RelRow> = {}): RelRow {
  return {
    relation: relation(),
    ownSide: 'source',
    ownValues: [],
    otherValues: [],
    direction: 'out',
    otherId: 'other',
    editable: false,
    ...overrides,
  }
}

describe('buildRelRows', () => {
  it('marks an outgoing one-way relation and reads the other side', () => {
    const ends: RelationEnds[] = [{ relation: relation(), ownSide: 'source', otherSide: 'target', editable: true }]
    const [built] = buildRelRows('me', ends, [[alias('source', '母'), alias('target', '子')]])
    expect(built.direction).toBe('out')
    expect(built.otherId).toBe('other')
    expect(built.editable).toBe(true)
    expect(built.ownValues).toEqual([])
    expect(built.otherValues.map((a) => a.text)).toEqual(['子'])
  })

  it('marks an incoming relation and reads the target side as own', () => {
    const incoming = relation({ sourceEntryId: 'other', targetEntryId: 'me' })
    const ends: RelationEnds[] = [{ relation: incoming, ownSide: 'target', otherSide: 'source' }]
    const [built] = buildRelRows('me', ends, [[alias('source', '主'), alias('target', '從')]])
    expect(built.direction).toBe('in')
    expect(built.otherId).toBe('other')
    expect(built.ownValues.map((a) => a.text)).toEqual(['從'])
    expect(built.otherValues).toEqual([])
    expect(built.editable).toBe(false)
  })

  it('marks a bidirectional relation as both and keeps its source-side values', () => {
    const both = relation({ bidirectional: true, aliasesEnabled: true })
    const ends: RelationEnds[] = [{ relation: both, ownSide: 'target', otherSide: 'source' }]
    const [built] = buildRelRows('me', ends, [[alias('source', '甲'), alias('target', '乙')]])
    expect(built.direction).toBe('both')
    expect(built.ownValues.map((a) => a.text)).toEqual(['乙'])
    expect(built.otherValues.map((a) => a.text)).toEqual(['甲'])
  })

  it('hides legacy source rows on one-way relations', () => {
    const ends: RelationEnds[] = [{ relation: relation(), ownSide: 'source', otherSide: 'source' }]
    const [built] = buildRelRows('me', ends, [[alias('source', '舊')]])
    expect(built.ownValues).toEqual([])
    expect(built.otherValues).toEqual([])
  })

  it('shows legacy source rows on bidirectional relations', () => {
    const ends: RelationEnds[] = [{ relation: relation({ bidirectional: true, aliasesEnabled: true }), ownSide: 'source', otherSide: 'source' }]
    const [built] = buildRelRows('me', ends, [[alias('source', '舊')]])
    expect(built.ownValues.map((a) => a.text)).toEqual(['舊'])
  })

  it('reads no own values when the entry holds no side', () => {
    const ends: RelationEnds[] = [{ relation: relation(), ownSide: null, otherSide: 'target' }]
    const [built] = buildRelRows('me', ends, [[alias('source', '甲'), alias('target', '乙')]])
    expect(built.ownValues).toEqual([])
    expect(built.otherValues.map((a) => a.text)).toEqual(['乙'])
  })
})

describe('aliasMention', () => {
  const self = { entryId: 'me', handle: 'me' }

  it('holds the source-side value on the source entry', () => {
    const text = aliasMention(row(), alias('source', '母'), 0, self, names)
    expect(text).toBe(formatMention({ handle: 'me', head: '隸屬', other: 'other', idx: 1 }))
  })

  it('holds the target-side value on the other entry', () => {
    const text = aliasMention(row(), alias('target', '子'), 2, self, names)
    expect(text).toBe(formatMention({ handle: 'other', head: '隸屬', other: 'me', idx: 3 }))
  })

  it('returns null while the other entry has no handle', () => {
    expect(aliasMention(row(), alias('source', '母'), 0, self, {})).toBeNull()
  })
})
