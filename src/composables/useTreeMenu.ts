import type { ManuscriptNode, NodeKind } from '@/api/manuscript'
import { arrangeMenu, useMenuItem, type MenuId, type MenuRow } from '@/composables/menuModel'
import { useLabel } from '@/i18n/label'

export interface CreateTarget {
  parentId: string | null
  kind: NodeKind
}

export interface MoveState {
  canMoveUp: boolean
  canMoveDown: boolean
}

/** Menu items for the chapter tree. `act` runs the chosen item for the node the menu was opened on. Creation follows the backend parent rules in manuscript.rs. */
export function useTreeMenu() {
  const label = useLabel()
  const menuItem = useMenuItem()

  function childKindOf(kind: NodeKind): NodeKind | null {
    if (kind === 'volume') return 'chapter'
    if (kind === 'chapter') return 'scene'
    return null
  }

  /** Where an item creates a node, or null when the item does not create one in this context. */
  function creationTarget(id: MenuId, subject: ManuscriptNode | null): CreateTarget | null {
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

  /** Toolbar creation items for the focused node. A volume is always possible, a scene needs a chapter in context. */
  function creationRows(focus: ManuscriptNode | null, act: (id: MenuId) => void, noScenes = false): MenuRow[] {
    const sceneReason = creationTarget('newScene', focus) ? undefined : label('請先選擇一章或一個場景', 'Select a chapter or scene first')
    return arrangeMenu([
      menuItem('newVolume', () => act('newVolume')),
      menuItem('newChapter', () => act('newChapter')),
      ...(noScenes ? [] : [menuItem('newScene', () => act('newScene'), { disabledReason: sceneReason })]),
    ])
  }

  /** Node menu rows in the shared order. Items a node cannot use stay in place, disabled, with the reason. */
  function nodeRows(node: ManuscriptNode, moves: MoveState, act: (id: MenuId) => void, noScenes = false): MenuRow[] {
    const noView = label('章節不分 View，沒有可切換的 View', 'Manuscript nodes have no View to switch to')
    return arrangeMenu([
      menuItem('newChild', () => act('newChild'), {
        disabledReason:
          noScenes && node.kind === 'chapter'
            ? label('這個專案不使用場景', 'This project does not use scenes')
            : childKindOf(node.kind) ? undefined : label('場景之下不能新增子項', 'Scenes cannot have children'),
      }),
      menuItem('copyHandle', () => undefined, {
        disabledReason: label('卷、章與場景沒有代號', 'Volumes, chapters and scenes have no handle'),
      }),
      menuItem('switchView', () => undefined, { disabledReason: noView }),
      menuItem('rename', () => act('rename')),
      menuItem('moveUp', () => act('moveUp'), {
        disabledReason: moves.canMoveUp ? undefined : label('已在最上方', 'Already first'),
      }),
      menuItem('moveDown', () => act('moveDown'), {
        disabledReason: moves.canMoveDown ? undefined : label('已在最下方', 'Already last'),
      }),
      menuItem('move', () => undefined, {
        disabledReason: label('章節不能在專案與群組之間移動', 'Manuscript nodes cannot be moved between project and group'),
      }),
      menuItem('delete', () => act('delete')),
    ])
  }

  return { creationRows, creationTarget, nodeRows }
}
