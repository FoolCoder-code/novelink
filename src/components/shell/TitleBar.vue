<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Copy, Minus, Square, X } from 'lucide-vue-next'

defineProps<{
  /** Optional mono label shown next to the app name, for example "GROUP". */
  scope?: string
}>()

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
  <header class="nl-titlebar" data-tauri-drag-region>
    <div class="nl-titlebar__brand" data-tauri-drag-region>
      <span data-tauri-drag-region>NOVELINK</span>
      <span v-if="scope" class="nl-titlebar__scope" data-tauri-drag-region>{{ scope }}</span>
    </div>
    <div class="nl-wc">
      <button type="button" aria-label="最小化 Minimize" @click="minimize">
        <Minus aria-hidden="true" />
      </button>
      <button
        type="button"
        :aria-label="maximized ? '還原 Restore' : '最大化 Maximize'"
        @click="toggleMaximize"
      >
        <Copy v-if="maximized" aria-hidden="true" />
        <Square v-else aria-hidden="true" />
      </button>
      <button type="button" class="nl-wc__close" aria-label="關閉 Close" @click="close">
        <X aria-hidden="true" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.nl-titlebar__scope {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: .02em;
  color: var(--ink-muted);
}
</style>
