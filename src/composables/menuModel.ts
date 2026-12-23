import { useLabel } from '@/i18n/label'

/** Every action a context menu can show. Each menu lists its items in this order. */
export type MenuId =
  | 'newEntry'
  | 'newVolume'
  | 'newChapter'
  | 'newScene'
  | 'newChild'
  | 'copyHandle'
  | 'slots'
  | 'switchView'
  | 'rename'
  | 'moveUp'
  | 'moveDown'
  | 'move'
  | 'widthAuto'
  | 'widthFit'
  | 'foldAuto'
  | 'foldOpen'
  | 'foldClosed'
  | 'delete'

export interface MenuItem {
  id: MenuId
  label: string
  danger: boolean
  /** Set when the item cannot run here. It stays visible, dimmed, and says why. */
  disabledReason?: string
  /** Set on an item of a one-of-several choice: the menu marks the chosen one. */
  checked?: boolean
  run: () => void | Promise<void>
}

export interface MenuSeparator {
  id: string
  separator: true
}

export type MenuRow = MenuItem | MenuSeparator

// Groups in render order. A divider sits only between two non-empty groups.
const GROUPS: readonly (readonly MenuId[])[] = [
  ['newEntry', 'newVolume', 'newChapter', 'newScene', 'newChild'],
  ['copyHandle', 'slots', 'switchView'],
  ['rename', 'moveUp', 'moveDown', 'move'],
  ['widthAuto', 'widthFit'],
  ['foldAuto', 'foldOpen', 'foldClosed'],
  ['delete'],
]

const ORDER: readonly MenuId[] = GROUPS.flat()

/** Sorts items into the shared order and inserts dividers between groups. */
export function arrangeMenu(items: readonly MenuItem[]): MenuRow[] {
  const sorted = [...items].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))
  const rows: MenuRow[] = []
  let previous: number | null = null
  for (const item of sorted) {
    const group = GROUPS.findIndex((ids) => ids.includes(item.id))
    if (previous !== null && group !== previous) rows.push({ id: `separator:${group}`, separator: true })
    rows.push(item)
    previous = group
  }
  return rows
}

export interface MenuItemOptions {
  /** Where switchView and move go: the group or the project. Labels only. */
  target?: 'group' | 'project'
  disabledReason?: string
  /** For one item of a one-of-several choice: whether it is the chosen one. */
  checked?: boolean
}

/** Builds one item with the shared label and danger flag. A disabled item never runs. */
export function useMenuItem() {
  const label = useLabel()
  const names: Record<MenuId, (toGroup: boolean) => string> = {
    newEntry: () => label('新增條目', 'New entry'),
    newVolume: () => label('新增卷', 'New volume'),
    newChapter: () => label('新增章', 'New chapter'),
    newScene: () => label('新增場景', 'New scene'),
    newChild: () => label('新增子項', 'New child'),
    copyHandle: () => label('複製代號', 'Copy handle'),
    slots: () => label('欄位設計', 'Slots'),
    switchView: (toGroup) =>
      toGroup ? label('切換到群組 View', 'Switch to group View') : label('切換到專案 View', 'Switch to project View'),
    rename: () => label('重新命名', 'Rename'),
    moveUp: () => label('上移', 'Move up'),
    moveDown: () => label('下移', 'Move down'),
    move: (toGroup) => (toGroup ? label('移到群組', 'Move to group') : label('移到專案', 'Move to project')),
    widthAuto: () => label('調回自動寬度', 'Reset to auto width'),
    widthFit: () => label('調至最適寬度', 'Fit width'),
    foldAuto: () => label('自動折疊', 'Fold automatically'),
    foldOpen: () => label('保持展開', 'Keep open'),
    foldClosed: () => label('保持折疊', 'Keep folded'),
    delete: () => label('刪除', 'Delete'),
  }

  return function menuItem(id: MenuId, run: () => void | Promise<void>, options: MenuItemOptions = {}): MenuItem {
    const disabledReason = options.disabledReason
    return {
      id,
      label: names[id](options.target === 'group'),
      danger: id === 'delete',
      disabledReason,
      ...(options.checked === undefined ? {} : { checked: options.checked }),
      run: disabledReason ? () => undefined : run,
    }
  }
}
