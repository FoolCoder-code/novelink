import { ArrowDown, ArrowDownToLine, ArrowLeftRight, ArrowUp, Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Columns2, Ellipsis, FileText, FolderOpen, Image as ImageIcon, Info, LayoutGrid, List, LoaderCircle, Minus, PanelLeft, PanelRight, PenLine, Pencil, Plus, Search, SlidersHorizontal, Table, Trash2, X } from 'lucide-vue-next'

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
  'chevron-up': ChevronUp,
  more: Ellipsis,
  'arrow-up': ArrowUp,
  swap: ArrowLeftRight,
  'arrow-down': ArrowDown,
  'file-text': FileText,
  pencil: Pencil,
  trash: Trash2,
  'folder-open': FolderOpen,
  info: Info,
  sliders: SlidersHorizontal,
  image: ImageIcon,
  list: List,
  columns: Columns2,
  table: Table,
  grid: LayoutGrid,
  download: ArrowDownToLine,
  bookmark: Bookmark,
  clock: Clock,
  pen: PenLine,
  loader: LoaderCircle,
} as const

export type IconName = keyof typeof ICONS
