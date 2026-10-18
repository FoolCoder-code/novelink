<script setup lang="ts">
import { Comment, Fragment, Text, ref, useSlots } from 'vue'
import type { VNode } from 'vue'
import { useLabel } from '@/i18n/label'
import NavRail from './NavRail.vue'
import type { NavItem } from './NavRail.vue'
import ResizablePane from './ResizablePane.vue'
import StatusBar from './StatusBar.vue'
import type { StatusItem } from './StatusBar.vue'
import TitleBar from './TitleBar.vue'

const props = withDefaults(defineProps<{
  navTop: NavItem[]
  navBottom: NavItem[]
  current: string
  saved: boolean
  windowKind?: 'project' | 'group'
  projectName?: string
  statusItems?: StatusItem[]
  showSidebar?: boolean
  /** Narrows the sidebar pane for pages whose sidebar only holds the version switch. */
  sidebarSlim?: boolean
  showInspector?: boolean
  /** Keeps the inspector visible even when its slot is empty. */
  inspectorPersistent?: boolean
  /** Hides the chrome and keeps the page mounted, so the editor does not reload on toggle. */
  focus?: boolean
}>(), {
  statusItems: () => [],
  showSidebar: true,
  sidebarSlim: false,
  showInspector: true,
  inspectorPersistent: false,
  focus: false,
})

const emit = defineEmits<{ navigate: [id: string]; search: [] }>()

const slots = useSlots()
const label = useLabel()
const sidebarWidth = ref(240)

function hasRealContent(nodes: VNode[]): boolean {
  return nodes.some((node) => {
    if (node.type === Comment) return false
    if (node.type === Text) return String(node.children ?? '').trim() !== ''
    if (node.type === Fragment) return Array.isArray(node.children) && hasRealContent(node.children as VNode[])
    return true
  })
}

function inspectorHasContent(): boolean {
  const render = slots.inspector
  return render ? hasRealContent(render()) : false
}
</script>

<template>
  <div class="nl nl-shell">
    <TitleBar
      v-show="!props.focus"
      :window-kind="props.windowKind"
      :project-name="props.projectName"
      @search="emit('search')"
    />
    <div class="nl-shell__body">
      <NavRail
        v-show="!props.focus"
        :top="props.navTop"
        :bottom="props.navBottom"
        :current="props.current"
        :tinted="props.windowKind === 'group'"
        @select="emit('navigate', $event)"
      />
      <ResizablePane
        v-if="props.showSidebar"
        v-show="!props.focus"
        v-model="sidebarWidth"
        :min="props.sidebarSlim ? 180 : 220"
        :max="props.sidebarSlim ? 200 : 264"
        side="right"
        :label="label('側欄寬度', 'Sidebar width')"
      >
        <div class="nl-shell__sidebar-pane">
          <aside id="shell-sidebar" class="nl-shell__sidebar" :aria-label="label('側欄', 'Sidebar')">
            <slot name="sidebar" />
          </aside>
          <div v-if="$slots['sidebar-foot']" class="nl-shell__sidebar-foot">
            <slot name="sidebar-foot" />
          </div>
        </div>
      </ResizablePane>
      <main class="nl-shell__main">
        <slot />
      </main>
      <aside
        v-if="props.showInspector && (props.inspectorPersistent || inspectorHasContent())"
        v-show="!props.focus"
        id="shell-inspector"
        class="nl-shell__inspector"
        :aria-label="label('檢視面板', 'Inspector')"
      >
        <slot name="inspector" />
      </aside>
    </div>
    <StatusBar v-show="!props.focus" :saved="props.saved" :items="props.statusItems">
      <template #end>
        <slot name="status-end" />
      </template>
    </StatusBar>
  </div>
</template>

<style scoped>
.nl.nl-shell {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  height: 100vh;
  min-width: 960px;
  min-height: 600px;
  margin: 0;
  padding: 0;
}

.nl-shell > header,
.nl-shell > footer {
  flex: none;
}

.nl-shell__body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

.nl-shell__body > :not(.nl-shell__main) {
  flex: none;
}

.nl-shell__main {
  flex: 1 1 0;
  min-width: 0;
  overflow: auto;
  background: var(--surface-1);
}

.nl-shell__sidebar-pane {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--surface-0);
  border-right: 1px solid var(--border);
}

.nl-shell__sidebar {
  box-sizing: border-box;
  flex: 1 1 auto;
  min-height: 0;
}

.nl-shell__sidebar-foot {
  flex: none;
  padding: 12px 8px;
  border-top: 1px solid var(--border);
}

.nl-shell__inspector {
  box-sizing: border-box;
  width: 320px;
  height: 100%;
  overflow: auto;
  background: var(--surface-2);
  border-left: 1px solid var(--border);
}
</style>
