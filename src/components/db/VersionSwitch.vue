<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { ArrowLeftRight } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'
import { useVersionSwitch } from '@/composables/useVersionSwitch'

const { mode, canSwitch, reason, candidates, loadCandidates, switchTo } = useVersionSwitch()

const label = useLabel()
const uid = useId()
const rootEl = ref<HTMLElement>()
const buttonEl = ref<HTMLButtonElement>()
const menuEl = ref<HTMLElement>()
const open = ref(false)

const isMenu = computed(() => mode.value === 'toProject' && candidates.value.length > 1)
const switchLabel = computed(() =>
  mode.value === 'toGroup' ? label('切換到群組版', 'Switch to Group') : label('切換到專案版', 'Switch to Project'),
)

function menuItems(): HTMLButtonElement[] {
  return Array.from(menuEl.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
}

function close(returnFocus: boolean) {
  open.value = false
  if (returnFocus) buttonEl.value?.focus()
}

async function openMenu() {
  open.value = true
  await nextTick()
  menuItems()[0]?.focus()
}

// Candidates reload on every activation so the menu never shows a stale list.
async function activate() {
  if (!canSwitch.value) return
  if (mode.value === 'toGroup') {
    await switchTo()
    return
  }
  await loadCandidates()
  if (candidates.value.length === 1) await switchTo()
  else if (candidates.value.length > 1) await openMenu()
}

async function pick(path: string) {
  close(true)
  await switchTo(path)
}

function onClick() {
  if (open.value) close(true)
  else void activate()
}

function onButtonKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    close(true)
  } else if (event.key === 'ArrowDown' && isMenu.value && !open.value) {
    event.preventDefault()
    void activate()
  }
}

function onItemKey(event: KeyboardEvent, path: string) {
  if (event.key === 'Enter') {
    event.preventDefault()
    void pick(path)
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    close(true)
    return
  }
  if (event.key === 'Tab') {
    close(false)
    return
  }
  const items = menuItems()
  const index = items.indexOf(event.currentTarget as HTMLButtonElement)
  const count = items.length
  const keys: Record<string, number | undefined> = {
    ArrowDown: (index + 1) % count,
    ArrowUp: (index - 1 + count) % count,
    Home: 0,
    End: count - 1,
  }
  const next = keys[event.key]
  if (next === undefined) return
  event.preventDefault()
  items[next]?.focus()
}

function onDocPointerDown(event: Event) {
  if (open.value && !rootEl.value?.contains(event.target as Node)) close(false)
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown)
  void loadCandidates()
})

onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocPointerDown))

watch(mode, () => void loadCandidates())
watch(isMenu, (value) => {
  if (!value) open.value = false
})
</script>

<template>
  <div v-if="mode" ref="rootEl" class="vs">
    <button
      ref="buttonEl"
      type="button"
      class="nl-btn nl-btn--xs nl-btn--secondary vs-btn"
      :aria-disabled="canSwitch ? undefined : 'true'"
      :aria-haspopup="isMenu ? 'menu' : undefined"
      :aria-expanded="isMenu ? open : undefined"
      :aria-controls="isMenu && open ? `${uid}-menu` : undefined"
      :title="reason ?? undefined"
      @click="onClick"
      @keydown="onButtonKey"
    >
      <ArrowLeftRight :size="12" aria-hidden="true" />
      {{ switchLabel }}
    </button>
    <div
      v-if="isMenu && open"
      :id="`${uid}-menu`"
      ref="menuEl"
      class="vs-menu"
      role="menu"
      :aria-label="label('選擇專案', 'Projects')"
    >
      <button
        v-for="p in candidates"
        :key="p.id"
        type="button"
        class="vs-menu__item"
        role="menuitem"
        tabindex="-1"
        @click="pick(p.path)"
        @keydown="onItemKey($event, p.path)"
      >
        {{ p.name }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.vs { position: relative; display: inline-block; flex: none; }
.vs-btn[aria-disabled="true"] { opacity: 0.5; cursor: not-allowed; }
.vs-btn:focus-visible,
.vs-menu__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.vs-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 160px;
  padding: 4px;
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
}
.vs-menu__item {
  display: flex;
  align-items: center;
  height: var(--control-sm);
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
  white-space: nowrap;
  text-align: left;
  cursor: pointer;
}
.vs-menu__item:hover { background: var(--surface-0); }
@media (prefers-reduced-motion: reduce) {
  .vs-btn { transition: none; }
}
</style>
