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
import type { NavItem } from '@/components/shell/NavRail.vue'

export interface NavDef extends NavItem {
  to: string
}

export type NavScope = 'project' | 'group'

const lists: Record<NavScope, { top: NavDef[]; bottom: NavDef[] }> = {
  project: {
    top: [
      { id: 'overview', label: '概覽 Overview', icon: LayoutGrid, to: '/overview' },
      { id: 'write', label: '寫作 Writing', icon: PenLine, to: '/write' },
      { id: 'db', label: '設定庫 DB', icon: Database, to: '/db' },
      { id: 'timeline', label: '時間軸 Timeline', icon: Clock, to: '/timeline' },
      { id: 'graph', label: '關係圖 Graph', icon: Share2, to: '/graph' },
    ],
    bottom: [
      { id: 'projects', label: '專案 Projects', icon: FolderOpen, to: '/projects' },
      { id: 'project-settings', label: '專案設定 Project settings', icon: SlidersHorizontal, to: '/settings/project' },
      { id: 'global-settings', label: '全域設定 Global settings', icon: Settings, to: '/settings/global' },
    ],
  },
  group: {
    top: [
      { id: 'overview', label: '概覽 Overview', icon: LayoutGrid, to: '/group/overview' },
      { id: 'db', label: '設定庫 DB', icon: Database, to: '/group/db' },
      { id: 'timeline', label: '時間軸 Timeline', icon: Clock, to: '/group/timeline' },
    ],
    bottom: [
      { id: 'projects', label: '專案 Projects', icon: FolderOpen, to: '/projects' },
      { id: 'group-settings', label: '群組設定 Group settings', icon: Users, to: '/group/settings' },
      { id: 'global-settings', label: '全域設定 Global settings', icon: Settings, to: '/settings/global' },
    ],
  },
}

export function navigationFor(scope: NavScope): { top: NavDef[]; bottom: NavDef[] } {
  return lists[scope]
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
