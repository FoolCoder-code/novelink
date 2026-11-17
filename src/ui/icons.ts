import { Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, FolderOpen, FolderX, LoaderCircle, Minus, PanelLeft, PanelRight, Plus, Search, X } from 'lucide-vue-next'

/** One stroke weight for every icon, so none looks heavier than its neighbour. */
export const ICON_STROKE = 1.5

/** The icons the design uses. Code refers to them by these names; add an icon here before using it. */
export const ICONS = {
  check: Check,
  close: X,
  'panel-left': PanelLeft,
  'panel-right': PanelRight,
  plus: Plus,
  minus: Minus,
  search: Search,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  more: Ellipsis,
  'folder-open': FolderOpen,
  'folder-x': FolderX,
  loader: LoaderCircle,
} as const

export type IconName = keyof typeof ICONS
