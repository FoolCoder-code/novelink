import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, FolderOpen, Info, LoaderCircle, Minus, PanelLeft, PanelRight, Pencil, Plus, Search, Trash2, X } from 'lucide-vue-next'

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
  'arrow-up': ArrowUp,
  'arrow-down': ArrowDown,
  pencil: Pencil,
  trash: Trash2,
  'folder-open': FolderOpen,
  info: Info,
  loader: LoaderCircle,
} as const

export type IconName = keyof typeof ICONS
