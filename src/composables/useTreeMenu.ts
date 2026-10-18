import type { ManuscriptNode, NodeKind } from '@/api/manuscript'
import { useLabel } from '@/i18n/label'

export type TreeMenuItemId = 'newVolume' | 'newChapter' | 'newScene' | 'newChild' | 'rename' | 'moveUp' | 'moveDown' | 'delete'

export interface TreeMenuItem {
  id: TreeMenuItemId
  label: string
  danger: boolean
}

export interface TreeMenuSeparator {
  id: string
  separator: true
}

export type TreeMenuRow = TreeMenuItem | TreeMenuSeparator

export interface CreateTarget {
  parentId: string | null
  kind: NodeKind
}

export interface MoveState {
  canMoveUp: boolean
  canMoveDown: boolean
}

// Render order of the node menu groups. Dangerous actions stay in the last group.
const GROUP_ORDER = ['create', 'rename', 'order', 'danger'] as const
type TreeMenuGroup = (typeof GROUP_ORDER)[number]

/** Menu actions for the chapter tree. Creation follows the backend parent rules in manuscript.rs. */
export function useTreeMenu() {
  const label = useLabel()

  function text(id: TreeMenuItemId): string {
    const names: Record<TreeMenuItemId, () => string> = {
      newVolume: () => label('新增卷', 'New volume'),
      newChapter: () => label('新增章', 'New chapter'),
      newScene: () => label('新增場景', 'New scene'),
      newChild: () => label('新增子項', 'New child'),
      rename: () => label('重新命名', 'Rename'),
      moveUp: () => label('上移', 'Move up'),
      moveDown: () => label('下移', 'Move down'),
      delete: () => label('刪除', 'Delete'),
    }
    return names[id]()
  }

  function item(id: TreeMenuItemId): TreeMenuItem {
    return { id, label: text(id), danger: id === 'delete' }
  }

  function childKindOf(kind: NodeKind): NodeKind | null {
    if (kind === 'volume') return 'chapter'
    if (kind === 'chapter') return 'scene'
    return null
  }

  /** Where an item creates a node, or null when the item does not create one in this context. */
  function creationTarget(id: TreeMenuItemId, subject: ManuscriptNode | null): CreateTarget | null {
    if (id === 'newVolume') return { parentId: null, kind: 'volume' }
    if (id === 'newChapter') return { parentId: subject?.kind === 'volume' ? subject.id : null, kind: 'chapter' }
    if (id === 'newScene') {
      if (subject?.kind === 'chapter') return { parentId: subject.id, kind: 'scene' }
      if (subject?.kind === 'scene' && subject.parentId) return { parentId: subject.parentId, kind: 'scene' }
      return null
    }
    if (id === 'newChild' && subject) {
      const kind = childKindOf(subject.kind)
      return kind ? { parentId: subject.id, kind } : null
    }
    return null
  }

  /** Creation items for the focused node. A volume is always possible, a scene needs a chapter in context. */
  function creationRows(focus: ManuscriptNode | null): TreeMenuItem[] {
    const ids: TreeMenuItemId[] = ['newVolume', 'newChapter', 'newScene']
    return ids.filter((id) => creationTarget(id, focus) !== null).map(item)
  }

  /** Node menu rows in group order. Empty groups are skipped so a divider sits only between non-empty groups. */
  function nodeRows(node: ManuscriptNode, moves: MoveState): TreeMenuRow[] {
    const groups: Record<TreeMenuGroup, TreeMenuItem[]> = {
      create: childKindOf(node.kind) ? [item('newChild')] : [],
      rename: [item('rename')],
      order: [
        ...(moves.canMoveUp ? [item('moveUp')] : []),
        ...(moves.canMoveDown ? [item('moveDown')] : []),
      ],
      danger: [item('delete')],
    }
    const rows: TreeMenuRow[] = []
    for (const group of GROUP_ORDER) {
      const items = groups[group]
      if (items.length === 0) continue
      if (rows.length > 0) rows.push({ id: `separator:${group}`, separator: true })
      rows.push(...items)
    }
    return rows
  }

  return { creationRows, creationTarget, nodeRows }
}
