<script setup lang="ts">
import { Comment, Fragment, Text, ref, useSlots } from 'vue'
import type { VNode } from 'vue'
import { X } from 'lucide-vue-next'
import { useFocusStatusShown } from '@/composables/useFocusStatus'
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
  canBack?: boolean
  canForward?: boolean
  statusItems?: StatusItem[]
  showSidebar?: boolean
  showInspector?: boolean
  /** Keeps the inspector visible even when its slot is empty. */
  inspectorPersistent?: boolean
  /** The active page's panel has something to show, set through the inspector store. */
  inspectorContent?: boolean
  /** Hides the chrome and keeps the page mounted, so the editor does not reload on toggle. */
  focus?: boolean
  /** Where the page and the right panel do not both fit, the one to show; null keeps both. */
  onePane?: 'main' | 'inspector' | null
}>(), {
  statusItems: () => [],
  showSidebar: true,
  showInspector: true,
  inspectorPersistent: false,
  inspectorContent: false,
  focus: false,
  onePane: null,
})

const emit = defineEmits<{ navigate: [id: string]; search: []; 'close-inspector': []; back: []; forward: [] }>()

const slots = useSlots()
const label = useLabel()
const focusStatusShown = useFocusStatusShown()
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

function inspectorShown(): boolean {
  return !props.focus && (props.inspectorPersistent || props.inspectorContent || inspectorHasContent())
}

// The panel shows alone only while it shows at all, so the window is never blank.
function paneClass() {
  if (props.onePane === null) return {}
  const inspectorOnly = props.onePane === 'inspector' && inspectorShown()
  return { 'nl-shell--only-inspector': inspectorOnly, 'nl-shell--only-main': !inspectorOnly }
}
</script>

<template>
  <div class="nl nl-shell" :class="paneClass()">
    <TitleBar
      v-show="!props.focus"
      :window-kind="props.windowKind"
      :project-name="props.projectName"
      :can-back="props.canBack"
      :can-forward="props.canForward"
      @back="emit('back')"
      @forward="emit('forward')"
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
        :min="220"
        :max="264"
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
      <!-- Stays mounted when hidden, so pages can teleport into it. -->
      <aside
        v-if="props.showInspector"
        v-show="inspectorShown()"
        id="shell-inspector"
        class="nl-shell__inspector"
        :aria-label="label('檢視面板', 'Inspector')"
      >
        <div v-if="props.inspectorContent && !props.inspectorPersistent" class="nl-shell__inspector-bar">
          <button
            type="button"
            class="nl-shell__inspector-close"
            :aria-label="label('關閉面板', 'Close panel')"
            @click="emit('close-inspector')"
          >
            <X />
          </button>
        </div>
        <slot name="inspector" />
      </aside>
    </div>
    <!-- Focus mode covers the window, so the status bar moves above it there: its message must still show. -->
    <Teleport to="body" :disabled="!props.focus">
      <StatusBar v-show="!props.focus || focusStatusShown" :class="{ 'nl-status--over': props.focus }" :saved="props.saved" :items="props.statusItems">
        <template #end>
          <slot name="status-end" />
        </template>
      </StatusBar>
    </Teleport>
  </div>
</template>

<style scoped>
.nl.nl-shell {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  /* As wide as the window at any scale, or the window buttons would leave it. */
  height: 100%;
  margin: 0;
  padding: 0;
  /* The shell fills the window and scrolls inside. Clip, unlike hidden, also refuses scrollIntoView and focus(). */
  overflow: hidden;
  overflow: clip;
}

.nl-shell > header,
.nl-shell > footer {
  flex: none;
}

.nl-shell__body {
  container: shell / inline-size;
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow-x: auto;
  overflow-y: hidden;
}

.nl-shell__body > :not(.nl-shell__main) {
  flex: none;
}

.nl-status--over {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: var(--layer-status);
}

.nl-status--over :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-shell__main {
  flex: 1 1 0;
  /* What the smallest window leaves between both panels. A large scale scrolls the body sideways below that. */
  /* Anchors absolutely placed children, so they scroll with the page and cannot stretch the window. */
  position: relative;
  min-width: 340px;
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
  position: relative;
  width: 320px;
  height: 100%;
  /* The close bar takes its height from the panel below it, or the panel's last row is cut off. */
  display: flex;
  flex-direction: column;
  overflow: auto;
  background: var(--surface-2);
  border-left: 1px solid var(--border);
}

/* Narrower than the rail, the sidebar, the page's 340px and the panel, a page that allows it shows one of them. */
@container shell (max-width: 948px) {
  .nl-shell--only-main .nl-shell__inspector { display: none; }
  .nl-shell--only-inspector .nl-shell__main { display: none; }
  .nl-shell--only-inspector .nl-shell__inspector { flex: 1 1 0; width: auto; min-width: 0; }
}

.nl-shell__inspector-bar {
  flex: none;
  display: flex;
  justify-content: flex-end;
  padding: 4px var(--space-4) 0;
}

.nl-shell__inspector-close {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-muted);
  cursor: pointer;
}

.nl-shell__inspector-close svg {
  width: 14px;
  height: 14px;
}

.nl-shell__inspector-close:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
