<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { ArrowLeft, ArrowRight, Copy, Minus, Search, Square, X } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'

const props = defineProps<{
  /** Window scope; unset shows no tag. */
  windowKind?: 'project' | 'group'
  /** Current project name, shown after the brand. */
  projectName?: string
  canBack?: boolean
  canForward?: boolean
}>()

const emit = defineEmits<{
  search: []
  back: []
  forward: []
}>()

const label = useLabel()
const scopeTag = computed(() => {
  if (props.windowKind === 'group') return { text: 'GROUP', name: label('群組視窗', 'Group window') }
  if (props.windowKind === 'project') return { text: 'PROJECT', name: label('專案視窗', 'Project window') }
  return undefined
})
const maximized = ref(false)
let unlisten: (() => void) | undefined
let disposed = false

function appWindow() {
  return getCurrentWindow()
}

async function runWindowAction(action: () => Promise<void>) {
  try {
    await action()
  } catch (error) {
    console.error('Window action failed', error)
  }
}

async function syncMaximized() {
  try {
    maximized.value = await appWindow().isMaximized()
  } catch (error) {
    console.warn('Could not read maximized state', error)
  }
}

function minimize() {
  return runWindowAction(() => appWindow().minimize())
}

function toggleMaximize() {
  return runWindowAction(() => appWindow().toggleMaximize())
}

function close() {
  return runWindowAction(() => appWindow().close())
}

onMounted(async () => {
  await syncMaximized()
  try {
    const stop = await appWindow().onResized(() => {
      void syncMaximized()
    })
    if (disposed) {
      stop()
    } else {
      unlisten = stop
    }
  } catch (error) {
    console.warn('Could not listen for window resize', error)
  }
})

onBeforeUnmount(() => {
  disposed = true
  unlisten?.()
})
</script>

<template>
  <header
    class="nl-titlebar"
    :class="{ 'nl-titlebar--group': windowKind === 'group' }"
    data-tauri-drag-region
  >
    <div class="nl-titlebar__brand" data-tauri-drag-region>
      <span data-tauri-drag-region>NOVELINK</span>
      <span
        v-if="scopeTag"
        class="nl-tag nl-titlebar__scope"
        role="img"
        :aria-label="scopeTag.name"
        data-tauri-drag-region
      >{{ scopeTag.text }}</span>
    </div>
    <span v-if="projectName" class="nl-titlebar__project" data-tauri-drag-region>{{ projectName }}</span>
    <div class="nl-titlebar__steps">
      <button type="button" :aria-label="label('上一頁', 'Back')" :disabled="!canBack" @click="emit('back')"><ArrowLeft aria-hidden="true" /></button>
      <button type="button" :aria-label="label('下一頁', 'Forward')" :disabled="!canForward" @click="emit('forward')"><ArrowRight aria-hidden="true" /></button>
    </div>
    <button
      type="button"
      class="nl-titlebar__search"
      :aria-label="label('搜尋', 'Search')"
      aria-keyshortcuts="Control+K"
      @click="emit('search')"
    >
      <Search aria-hidden="true" />
      <span>{{ label('搜尋或輸入指令', 'Search or enter a command') }}</span>
      <kbd class="nl-kbd">Ctrl K</kbd>
    </button>
    <div class="nl-wc">
      <button type="button" :aria-label="label('最小化', 'Minimize')" @click="minimize">
        <Minus aria-hidden="true" />
      </button>
      <button
        type="button"
        :aria-label="maximized ? label('還原', 'Restore') : label('最大化', 'Maximize')"
        @click="toggleMaximize"
      >
        <Copy v-if="maximized" aria-hidden="true" />
        <Square v-else aria-hidden="true" />
      </button>
      <button type="button" class="nl-wc__close" :aria-label="label('關閉', 'Close')" @click="close">
        <X aria-hidden="true" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.nl-titlebar__scope {
  flex: none;
  border-color: var(--accent-text);
  color: var(--accent-text);
}

.nl-titlebar--group {
  box-shadow: inset 0 -2px 0 var(--accent);
}

.nl-titlebar__brand {
  flex: none;
  white-space: nowrap;
}

.nl-wc {
  flex: none;
}

.nl-titlebar__project {
  flex: 0 1 auto;
  min-width: 0;
  margin-left: 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: .02em;
  color: var(--ink-muted);
}

.nl-titlebar__steps {
  display: flex;
  flex: none;
  gap: 2px;
  margin-left: 12px;
}

.nl-titlebar__steps button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink);
  cursor: pointer;
}

.nl-titlebar__steps button:hover:not(:disabled) {
  background: var(--border);
}

.nl-titlebar__steps button:disabled {
  color: var(--ink-disabled);
  cursor: default;
}

.nl-titlebar__steps button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}

.nl-titlebar__steps svg {
  width: 16px;
  height: 16px;
  stroke-width: 1.5;
}

.nl-titlebar__search {
  flex: 0 1 380px;
  min-width: 0;
  white-space: nowrap;
  font-family: inherit;
  cursor: pointer;
}

.nl-titlebar__search span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nl-titlebar__search svg {
  flex: none;
  width: 12px;
  height: 12px;
}

.nl-titlebar__search .nl-kbd {
  flex: none;
  margin-left: auto;
  white-space: nowrap;
}

.nl-wc svg {
  width: 18px;
  height: 18px;
  stroke-width: 1.33;
}

.nl-titlebar__search:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
