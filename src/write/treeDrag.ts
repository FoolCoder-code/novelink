import type { ManuscriptNode, NodeKind } from '@/api/manuscript'

export type DropIndicator = 'before' | 'after' | 'inside'

export interface DropTarget {
  parentId: string | null
  /** Final position among the target parent's children, excluding the dragged node. */
  index: number
  indicator: DropIndicator
  rowId: string
}

export interface DropPointer {
  nodes: ManuscriptNode[]
  draggedId: string
  rowId: string
  /** Pointer y relative to the top of the row. */
  offsetY: number
  rowHeight: number
}

type RowZone = 'before' | 'after' | 'middle'

const EDGE_RATIO = 0.25

/** The kind a node may be dropped inside. Volumes never nest. */
const CONTAINER_OF: Record<NodeKind, NodeKind | null> = {
  volume: null,
  chapter: 'volume',
  scene: 'chapter',
}

/** Top quarter is before, bottom quarter is after, the rest is the middle. */
export function rowZone(offsetY: number, rowHeight: number): RowZone {
  if (rowHeight <= 0) return 'middle'
  const ratio = offsetY / rowHeight
  if (ratio < EDGE_RATIO) return 'before'
  if (ratio > 1 - EDGE_RATIO) return 'after'
  return 'middle'
}

/** Whether `id` sits anywhere below `ancestorId` in the tree. */
export function isWithin(nodes: ManuscriptNode[], id: string, ancestorId: string): boolean {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  let current = byId.get(id)?.parentId ?? null
  while (current !== null) {
    if (current === ancestorId) return true
    current = byId.get(current)?.parentId ?? null
  }
  return false
}

function siblingsExcluding(nodes: ManuscriptNode[], parentId: string | null, excludedId: string): ManuscriptNode[] {
  return nodes
    .filter((node) => node.parentId === parentId && node.id !== excludedId)
    .sort((a, b) => a.sort - b.sort)
}

/** Resolves a drop on a specific row with a specific indicator. Returns null when the backend rules refuse it. */
export function resolveTarget(
  nodes: ManuscriptNode[],
  draggedId: string,
  rowId: string,
  indicator: DropIndicator,
): DropTarget | null {
  const dragged = nodes.find((node) => node.id === draggedId)
  const row = nodes.find((node) => node.id === rowId)
  if (!dragged || !row || rowId === draggedId || isWithin(nodes, rowId, draggedId)) return null

  const sameKind = dragged.kind === row.kind
  if (indicator === 'inside' ? CONTAINER_OF[dragged.kind] !== row.kind : !sameKind) return null

  const parentId = indicator === 'inside' ? row.id : row.parentId
  if (dragged.kind === 'volume' && parentId !== null) return null
  if (parentId !== null && (parentId === draggedId || isWithin(nodes, parentId, draggedId))) return null

  const siblings = siblingsExcluding(nodes, parentId, draggedId)
  const index =
    indicator === 'inside'
      ? siblings.length
      : siblings.findIndex((node) => node.id === rowId) + (indicator === 'after' ? 1 : 0)
  return { parentId, index, indicator, rowId }
}

/**
 * Drop target for a pointer over a row. A middle zone is "inside" when the kind allows it,
 * otherwise it falls back to the nearer edge.
 */
export function dropTargetAt(pointer: DropPointer): DropTarget | null {
  const { nodes, draggedId, rowId, offsetY, rowHeight } = pointer
  const dragged = nodes.find((node) => node.id === draggedId)
  const row = nodes.find((node) => node.id === rowId)
  if (!dragged || !row) return null

  const zone = rowZone(offsetY, rowHeight)
  if (zone === 'middle' && CONTAINER_OF[dragged.kind] === row.kind) {
    return resolveTarget(nodes, draggedId, rowId, 'inside')
  }
  const edge = zone === 'middle' ? (offsetY < rowHeight / 2 ? 'before' : 'after') : zone
  return resolveTarget(nodes, draggedId, rowId, edge)
}

/** Moves a chapter out of its volume to root, just after the volume. Scenes stay in their chapter. */
export function outdentTarget(nodes: ManuscriptNode[], nodeId: string): DropTarget | null {
  const node = nodes.find((candidate) => candidate.id === nodeId)
  const parent = node?.parentId ? nodes.find((candidate) => candidate.id === node.parentId) : undefined
  if (node?.kind !== 'chapter' || !parent) return null
  const siblings = siblingsExcluding(nodes, null, nodeId)
  return { parentId: null, index: siblings.findIndex((sibling) => sibling.id === parent.id) + 1, indicator: 'after', rowId: parent.id }
}
