import { ArrowLeftRight, Redo2, SunMoon, Undo2 } from 'lucide-vue-next'
import type { Component } from 'vue'
import { navigationFor, type NavScope } from '@/shell/navigation'

export type Translate = (zh: string, en: string) => string
export type PaletteSection = 'entries' | 'manuscript' | 'actions'
export type VersionMode = 'toGroup' | 'toProject'

/** What commands read and do. The palette builds it from the live stores. */
export interface PaletteContext {
  scope: NavScope
  hasSession: boolean
  versionMode: VersionMode | null
  canSwitchVersion: boolean
  navigate: (path: string) => unknown
  toggleTheme: () => void
  switchVersion: () => unknown
  undo: (redo: boolean) => unknown
}

export interface PaletteCommand {
  id: string
  section: PaletteSection
  label: (translate: Translate, context: PaletteContext) => string
  /** Extra search terms, in both languages. Matched with the label. */
  keywords: readonly string[]
  icon: Component
  shortcut?: string
  available: (context: PaletteContext) => boolean
  run: (context: PaletteContext) => unknown
}

// Nav items that are reachable without an open session. Mirrors App.vue.
const SESSIONLESS_NAV_IDS = ['projects', 'global-settings']
// 寫作 (writing) is left out until its route exists.
const NAV_COMMAND_IDS = ['overview', 'db', 'timeline', 'graph', 'projects', 'project-settings', 'group-settings', 'global-settings']

function navCommands(scope: NavScope): PaletteCommand[] {
  const { top, bottom } = navigationFor(scope)
  return [...top, ...bottom]
    .filter((item) => NAV_COMMAND_IDS.includes(item.id))
    .map((item) => ({
      id: `nav-${item.id}`,
      section: 'actions',
      label: () => item.label,
      keywords: [],
      icon: item.icon,
      available: (context) => context.hasSession || SESSIONLESS_NAV_IDS.includes(item.id),
      run: (context) => context.navigate(item.to),
    }))
}

const toggleTheme: PaletteCommand = {
  id: 'toggle-theme',
  section: 'actions',
  label: (translate) => translate('切換主題', 'Toggle theme'),
  keywords: ['theme', 'dark', 'light', '主題', '深色', '淺色'],
  icon: SunMoon,
  available: () => true,
  run: (context) => context.toggleTheme(),
}

const switchVersion: PaletteCommand = {
  id: 'switch-version',
  section: 'actions',
  label: (translate, context) =>
    context.versionMode === 'toProject'
      ? translate('切換到專案 View', 'Switch to project View')
      : translate('切換到群組 View', 'Switch to group View'),
  keywords: ['version', 'group', 'project', '版本', '群組', '專案'],
  icon: ArrowLeftRight,
  available: (context) => context.canSwitchVersion,
  run: (context) => context.switchVersion(),
}

const undoCommands: PaletteCommand[] = [
  {
    id: 'undo',
    section: 'actions',
    label: (translate) => translate('復原上一個操作', 'Undo the last action'),
    keywords: ['undo', '復原', '還原'],
    icon: Undo2,
    available: (context) => context.hasSession && context.scope === 'project',
    run: (context) => context.undo(false),
  },
  {
    id: 'redo',
    section: 'actions',
    label: (translate) => translate('重做', 'Redo'),
    keywords: ['redo', '重做'],
    icon: Redo2,
    available: (context) => context.hasSession && context.scope === 'project',
    run: (context) => context.undo(true),
  },
]

/** Every action command for a scope, in display order. Add new commands here. */
export function actionCommands(scope: NavScope): PaletteCommand[] {
  return [...navCommands(scope), ...undoCommands, toggleTheme, switchVersion]
}

/** Available commands whose label or keywords contain the query. An empty query keeps them all. */
export function filterCommands(
  commands: readonly PaletteCommand[],
  query: string,
  context: PaletteContext,
  translate: Translate,
): PaletteCommand[] {
  const needle = query.trim().toLowerCase()
  return commands.filter((command) => {
    if (!command.available(context)) return false
    if (needle === '') return true
    const label = command.label(translate, context).toLowerCase()
    return label.includes(needle) || command.keywords.some((word) => word.toLowerCase().includes(needle))
  })
}
