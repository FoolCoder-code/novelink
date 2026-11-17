<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import UiIconButton from './UiIconButton.vue'
import { foldLevel } from './shellFold'

const props = defineProps<{
  /** The shell's own width in pixels. Measured from the shell when left out; set it to fix the width, as tests do. */
  width?: number
  sidebarLabel: string
  inspectorLabel: string
}>()

const root = ref<HTMLElement | null>(null)
const measured = ref(0)
let observer: ResizeObserver | null = null
onMounted(() => {
  if (!root.value || typeof ResizeObserver === 'undefined') return
  measured.value = root.value.clientWidth
  observer = new ResizeObserver(() => { measured.value = root.value?.clientWidth ?? 0 })
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())

const fold = computed(() => foldLevel(props.width ?? measured.value))
const sidebarFolded = computed(() => fold.value === 'sidebars')
const inspectorFolded = computed(() => fold.value !== 'none')

const sidebarOpen = ref(false)
const inspectorOpen = ref(false)
// A region that is back in its place needs no overlay state.
watch(fold, () => { sidebarOpen.value = false; inspectorOpen.value = false })

const showSidebar = computed(() => !sidebarFolded.value || sidebarOpen.value)
const showInspector = computed(() => !inspectorFolded.value || inspectorOpen.value)

function close() {
  sidebarOpen.value = false
  inspectorOpen.value = false
}
</script>

<template>
  <div ref="root" class="ui-shell" :data-fold="fold" data-ui="shell" @keydown.esc="close">
    <div class="ui-shell__body">
      <nav class="ui-shell__rail" data-region="rail"><slot name="rail" /></nav>
      <aside
        v-show="showSidebar"
        class="ui-shell__side ui-shell__side--left"
        data-region="sidebar"
        :data-layered="sidebarFolded && sidebarOpen ? '' : undefined"
        :aria-label="sidebarLabel"
      >
        <slot name="sidebar" />
      </aside>
      <main class="ui-shell__main" data-region="main">
        <div v-if="inspectorFolded" class="ui-shell__folds">
          <UiIconButton
            v-if="sidebarFolded"
            icon="panel-left"
            :label="sidebarLabel"
            data-ui="shell-toggle"
            :aria-expanded="sidebarOpen"
            @click="sidebarOpen = !sidebarOpen"
          />
          <span class="ui-shell__fill" />
          <UiIconButton
            icon="panel-right"
            :label="inspectorLabel"
            data-ui="shell-toggle"
            :aria-expanded="inspectorOpen"
            @click="inspectorOpen = !inspectorOpen"
          />
        </div>
        <slot />
      </main>
      <aside
        v-show="showInspector"
        class="ui-shell__side ui-shell__side--right"
        data-region="inspector"
        :data-layered="inspectorFolded && inspectorOpen ? '' : undefined"
        :aria-label="inspectorLabel"
      >
        <slot name="inspector" />
      </aside>
    </div>
    <footer class="ui-shell__status" data-region="status"><slot name="status" /></footer>
  </div>
</template>

<style scoped>
.ui-shell {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 0;
  border: 1px solid var(--cat-ink);
  background: var(--cat-bg);
  color: var(--cat-ink);
  font: 400 var(--cat-text-md) / 1.5 var(--cat-font-sans);
}

.ui-shell__body {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

.ui-shell__rail {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  gap: var(--cat-space-2);
  box-sizing: border-box;
  width: var(--cat-rail-w);
  padding: var(--cat-space-2) 0;
  border-right: 1px solid var(--cat-ink);
  background: var(--cat-bar);
  color: var(--cat-bar-ink);
  /* An inverted region: the controls inside read the bar's ink, not the page's. */
  --cat-ink: var(--cat-bar-ink);
  --cat-focus: var(--cat-bar-ink);
  --cat-sel: var(--cat-bar-ink);
  --cat-sel-ink: var(--cat-bar);
  --cat-line-soft: color-mix(in srgb, var(--cat-bar-ink) 18%, var(--cat-bar));
}

.ui-shell__side {
  flex: none;
  box-sizing: border-box;
  width: var(--cat-side-w);
  padding: var(--cat-space-4);
  overflow: auto;
  background: var(--cat-panel);
}

.ui-shell__side--left { border-right: 1px solid var(--cat-ink); }
.ui-shell__side--right { border-left: 1px solid var(--cat-ink); }

/* Opened from a fold: laid over the main area, deliberately. */
.ui-shell__side[data-layered] {
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 2;
}
.ui-shell__side--left[data-layered] { left: var(--cat-rail-w); }
.ui-shell__side--right[data-layered] { right: 0; }

.ui-shell__main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}

.ui-shell__folds {
  display: flex;
  flex: none;
  align-items: center;
  padding: var(--cat-space-1) var(--cat-space-2);
  border-bottom: 1px solid var(--cat-line);
}

.ui-shell__fill { flex: 1 1 auto; }

.ui-shell__status {
  display: flex;
  flex: none;
  align-items: center;
  box-sizing: border-box;
  height: var(--cat-status-h);
  padding: 0 var(--cat-space-4);
  border-top: 1px solid var(--cat-ink);
  background: var(--cat-bar);
  color: var(--cat-bar-ink);
  font-size: var(--cat-text-sm);
  white-space: nowrap;
}
</style>
