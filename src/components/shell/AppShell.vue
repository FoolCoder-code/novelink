<script setup lang="ts">
import { ref } from 'vue'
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
  scope?: string
  projectName?: string
  statusItems?: StatusItem[]
  showSidebar?: boolean
  showInspector?: boolean
  focus?: boolean
}>(), {
  statusItems: () => [],
  showSidebar: true,
  showInspector: true,
  focus: false,
})

const emit = defineEmits<{ navigate: [id: string]; search: [] }>()

const sidebarWidth = ref(240)
</script>

<template>
  <div class="nl nl-shell">
    <template v-if="props.focus">
      <main class="nl-shell__main">
        <slot />
      </main>
    </template>
    <template v-else>
      <TitleBar :scope="props.scope" :project-name="props.projectName" @search="emit('search')" />
      <div class="nl-shell__body">
        <NavRail
          :top="props.navTop"
          :bottom="props.navBottom"
          :current="props.current"
          @select="emit('navigate', $event)"
        />
        <ResizablePane
          v-if="props.showSidebar"
          v-model="sidebarWidth"
          :min="220"
          :max="264"
          side="right"
          label="側欄寬度 Sidebar width"
        >
          <aside id="shell-sidebar" class="nl-shell__sidebar" aria-label="側欄 Sidebar">
            <slot name="sidebar" />
          </aside>
        </ResizablePane>
        <main class="nl-shell__main">
          <slot />
        </main>
        <aside
          v-if="props.showInspector"
          class="nl-shell__inspector"
          aria-label="檢視面板 Inspector"
        >
          <slot name="inspector" />
        </aside>
      </div>
      <StatusBar :saved="props.saved" :items="props.statusItems">
        <template #end>
          <slot name="status-end" />
        </template>
      </StatusBar>
    </template>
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

.nl-shell__sidebar {
  box-sizing: border-box;
  height: 100%;
  background: var(--surface-0);
  border-right: 1px solid var(--border);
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
