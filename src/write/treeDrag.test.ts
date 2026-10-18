import { describe, expect, it } from 'vitest'
import type { ManuscriptNode, NodeKind } from '@/api/manuscript'
import { dropTargetAt, isWithin, outdentTarget, resolveTarget, rowZone, type DropIndicator } from './treeDrag'

function node(id: string, kind: NodeKind, parentId: string | null, sort = 0): ManuscriptNode {
  return { id, parentId, kind, title: id, bodyJson: null, wordCount: 0, wordCountAll: 0, sort }
}

// v1 ─ c1 ─ s1, s2
// v2 ─ c3
// c2 (root) ─ s3
const tree: ManuscriptNode[] = [
  node('v1', 'volume', null, 0),
  node('v2', 'volume', null, 1),
  node('c1', 'chapter', 'v1', 0),
  node('c3', 'chapter', 'v2', 0),
  node('c2', 'chapter', null, 2),
  node('s1', 'scene', 'c1', 0),
  node('s2', 'scene', 'c1', 1),
  node('s3', 'scene', 'c2', 0),
]

const KINDS: Record<string, NodeKind> = { v1: 'volume', v2: 'volume', c1: 'chapter', c2: 'chapter', c3: 'chapter', s1: 'scene', s2: 'scene', s3: 'scene' }
const IDS = Object.keys(KINDS)
const INDICATORS: DropIndicator[] = ['before', 'after', 'inside']

/** Rule from the spec, written independently of the implementation. */
function allowedByKind(dragged: NodeKind, row: NodeKind, indicator: DropIndicator): boolean {
  if (indicator === 'inside') return (dragged === 'chapter' && row === 'volume') || (dragged === 'scene' && row === 'chapter')
  return dragged === row
}

describe('rowZone', () => {
  it('splits a row into top quarter, middle and bottom quarter', () => {
    expect(rowZone(0, 40)).toBe('before')
    expect(rowZone(9, 40)).toBe('before')
    expect(rowZone(10, 40)).toBe('middle')
    expect(rowZone(20, 40)).toBe('middle')
    expect(rowZone(30, 40)).toBe('middle')
    expect(rowZone(31, 40)).toBe('after')
    expect(rowZone(40, 40)).toBe('after')
  })

  it('treats a zero-height row as middle', () => {
    expect(rowZone(5, 0)).toBe('middle')
  })
})

describe('isWithin', () => {
  it('detects descendants and ignores the node itself and unrelated nodes', () => {
    expect(isWithin(tree, 's1', 'v1')).toBe(true)
    expect(isWithin(tree, 's1', 'c1')).toBe(true)
    expect(isWithin(tree, 'c1', 'c1')).toBe(false)
    expect(isWithin(tree, 's1', 'v2')).toBe(false)
    expect(isWithin(tree, 'v1', 's1')).toBe(false)
  })
})

describe('resolveTarget rules', () => {
  for (const dragged of IDS) {
    for (const row of IDS) {
      for (const indicator of INDICATORS) {
        const legal = allowedByKind(KINDS[dragged]!, KINDS[row]!, indicator)
        it(`${KINDS[dragged]} ${dragged} ${indicator} ${row} is ${legal ? 'allowed' : 'refused'}`, () => {
          const target = resolveTarget(tree, dragged, row, indicator)
          if (dragged === row || !legal) {
            expect(target).toBeNull()
            return
          }
          expect(target).not.toBeNull()
          expect(target!.indicator).toBe(indicator)
          expect(target!.rowId).toBe(row)
        })
      }
    }
  }

  it('places a dropped chapter after an existing chapter in the same parent', () => {
    expect(resolveTarget(tree, 'c3', 'c1', 'after')).toEqual({ parentId: 'v1', index: 1, indicator: 'after', rowId: 'c1' })
  })

  it('moves a chapter out of a volume to root before a root chapter', () => {
    expect(resolveTarget(tree, 'c1', 'c2', 'before')).toEqual({ parentId: null, index: 2, indicator: 'before', rowId: 'c2' })
  })

  it('appends into a container after its existing children', () => {
    expect(resolveTarget(tree, 'c2', 'v1', 'inside')).toEqual({ parentId: 'v1', index: 1, indicator: 'inside', rowId: 'v1' })
    expect(resolveTarget(tree, 's3', 'c1', 'inside')).toEqual({ parentId: 'c1', index: 2, indicator: 'inside', rowId: 'c1' })
  })

  it('counts the dragged node out of its own siblings when reordering in place', () => {
    const roots = [node('a', 'chapter', null, 0), node('b', 'chapter', null, 1), node('c', 'chapter', null, 2)]
    expect(resolveTarget(roots, 'a', 'c', 'after')?.index).toBe(2)
    expect(resolveTarget(roots, 'a', 'b', 'before')?.index).toBe(0)
    expect(resolveTarget(roots, 'c', 'a', 'before')?.index).toBe(0)
    expect(resolveTarget(roots, 'a', 'b', 'after')?.index).toBe(1)
  })

  it('refuses a drop into a descendant even when the kinds would match', () => {
    const nested = [node('c1', 'chapter', null, 0), node('c2', 'chapter', 'c1', 0)]
    expect(resolveTarget(nested, 'c1', 'c2', 'after')).toBeNull()
    expect(resolveTarget(nested, 'c1', 'c2', 'inside')).toBeNull()
  })

  it('refuses unknown ids', () => {
    expect(resolveTarget(tree, 'missing', 'c1', 'after')).toBeNull()
    expect(resolveTarget(tree, 'c1', 'missing', 'after')).toBeNull()
  })

  it('refuses a volume that would gain a parent', () => {
    const odd = [node('v1', 'volume', null, 0), node('v2', 'volume', 'v1', 0)]
    expect(resolveTarget(odd, 'v2', 'v1', 'inside')).toBeNull()
  })
})

describe('dropTargetAt', () => {
  const at = (draggedId: string, rowId: string, offsetY: number) =>
    dropTargetAt({ nodes: tree, draggedId, rowId, offsetY, rowHeight: 40 })

  it('drops before or after on the edges of a row', () => {
    expect(at('s3', 's1', 2)).toEqual({ parentId: 'c1', index: 0, indicator: 'before', rowId: 's1' })
    expect(at('s3', 's1', 38)).toEqual({ parentId: 'c1', index: 1, indicator: 'after', rowId: 's1' })
  })

  it('drops inside the middle of a container the kind may enter', () => {
    expect(at('s3', 'c1', 20)).toEqual({ parentId: 'c1', index: 2, indicator: 'inside', rowId: 'c1' })
    expect(at('c3', 'v1', 20)).toEqual({ parentId: 'v1', index: 1, indicator: 'inside', rowId: 'v1' })
  })

  it('falls back to the nearer edge in the middle when the kind cannot enter the row', () => {
    expect(at('s3', 's1', 15)).toEqual({ parentId: 'c1', index: 0, indicator: 'before', rowId: 's1' })
    expect(at('s3', 's1', 25)).toEqual({ parentId: 'c1', index: 1, indicator: 'after', rowId: 's1' })
    expect(at('v2', 'v1', 20)).toEqual({ parentId: null, index: 1, indicator: 'after', rowId: 'v1' })
  })

  it('returns null for a chapter over a volume edge and for a volume over a chapter', () => {
    expect(at('c2', 'v1', 2)).toBeNull()
    expect(at('v1', 'c2', 20)).toBeNull()
  })

  it('returns null when hovering the dragged node itself', () => {
    expect(at('c1', 'c1', 20)).toBeNull()
  })

  it('returns null for an unknown row', () => {
    expect(at('c1', 'nope', 20)).toBeNull()
  })
})

describe('outdentTarget', () => {
  it('moves a chapter out of its volume to root, just after the volume', () => {
    expect(outdentTarget(tree, 'c1')).toEqual({ parentId: null, index: 1, indicator: 'after', rowId: 'v1' })
  })

  it('refuses a scene, which must stay in its chapter', () => {
    expect(outdentTarget(tree, 's1')).toBeNull()
  })

  it('refuses nodes that have no parent', () => {
    expect(outdentTarget(tree, 'c2')).toBeNull()
    expect(outdentTarget(tree, 'v1')).toBeNull()
  })
})
