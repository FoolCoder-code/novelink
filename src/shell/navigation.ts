import {
  Clock,
  Database,
  FolderOpen,
  LayoutGrid,
  PenLine,
  Settings,
  Share2,
  SlidersHorizontal,
  Users,
} from 'lucide-vue-next'
import type { Component } from 'vue'
import { useLabel } from '@/i18n/label'
import type { NavItem } from '@/components/shell/NavRail.vue'

export interface NavDef extends NavItem {
  to: string
}

export type NavScope = 'project' | 'group'

interface NavSpec {
  id: string
  zh: string
  en: string
  icon: Component
  to: string
}

const lists: Record<NavScope, { top: NavSpec[]; bottom: NavSpec[] }> = {
  project: {
    top: [
      { id: 'overview', zh: '概覽', en: 'Overview', icon: LayoutGrid, to: '/overview' },
      { id: 'write', zh: '寫作', en: 'Writing', icon: PenLine, to: '/write' },
      { id: 'db', zh: '設定庫', en: 'DB', icon: Database, to: '/db' },
      { id: 'timeline', zh: '時間軸', en: 'Timeline', icon: Clock, to: '/timeline' },
      { id: 'graph', zh: '關係圖', en: 'Graph', icon: Share2, to: '/graph' },
    ],
    bottom: [
      { id: 'projects', zh: '專案', en: 'Projects', icon: FolderOpen, to: '/projects' },
      { id: 'project-settings', zh: '專案設定', en: 'Project settings', icon: SlidersHorizontal, to: '/settings/project' },
      { id: 'global-settings', zh: '全域設定', en: 'Global settings', icon: Settings, to: '/settings/global' },
    ],
  },
  group: {
    top: [
      { id: 'overview', zh: '概覽', en: 'Overview', icon: LayoutGrid, to: '/group/overview' },
      { id: 'db', zh: '設定庫', en: 'DB', icon: Database, to: '/group/db' },
      { id: 'timeline', zh: '時間軸', en: 'Timeline', icon: Clock, to: '/group/timeline' },
      { id: 'graph', zh: '關係圖', en: 'Graph', icon: Share2, to: '/group/graph' },
    ],
    bottom: [
      { id: 'projects', zh: '專案', en: 'Projects', icon: FolderOpen, to: '/projects' },
      { id: 'group-settings', zh: '群組設定', en: 'Group settings', icon: Users, to: '/group/settings' },
      { id: 'global-settings', zh: '全域設定', en: 'Global settings', icon: Settings, to: '/settings/global' },
    ],
  },
}

/** The label is read on each access, so a rendered nav item follows the language switch. */
function toDef(spec: NavSpec): NavDef {
  return {
    id: spec.id,
    icon: spec.icon,
    to: spec.to,
    get label() {
      return useLabel()(spec.zh, spec.en)
    },
  }
}

export function navigationFor(scope: NavScope): { top: NavDef[]; bottom: NavDef[] } {
  const { top, bottom } = lists[scope]
  return { top: top.map(toDef), bottom: bottom.map(toDef) }
}

export function currentNavId(scope: NavScope, path: string): string {
  const { top, bottom } = navigationFor(scope)
  let best = ''
  let bestLength = -1
  for (const item of [...top, ...bottom]) {
    const matches = path === item.to || path.startsWith(`${item.to}/`)
    if (matches && item.to.length > bestLength) {
      best = item.id
      bestLength = item.to.length
    }
  }
  return best
}
