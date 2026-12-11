<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useLabel } from '@/i18n/label'
import { useVersionSwitch } from '@/composables/useVersionSwitch'

const { mode, canSwitch, reason, candidates, loadCandidates, switchTo } = useVersionSwitch()

const label = useLabel()
const uid = useId()
const rootEl = ref<HTMLElement>()
const projectEl = ref<HTMLButtonElement>()
const menuEl = ref<HTMLElement>()
const open = ref(false)

// A project window shows the project version; a group window shows the group version.
const inGroup = computed(() => mode.value === 'toProject')
const inProject = computed(() => mode.value === 'toGroup')
const isMenu = computed(() => mode.value === 'toProject' && candidates.value.length > 1)
const groupReason = computed(() => (inGroup.value ? null : reason.value))
const projectReason = computed(() => (inProject.value ? null : reason.value))

function menuItems(): HTMLButtonElement[] {
  return Array.from(menuEl.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
}

function close(returnFocus: boolean) {
  open.value = false
  if (returnFocus) projectEl.value?.focus()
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

async function pickGroup() {
  if (inGroup.value || !canSwitch.value) return
  await switchTo()
}

async function pickProject() {
  if (inProject.value) return
  await activate()
}

async function pick(path: string) {
  close(true)
  await switchTo(path)
}

function onProjectClick() {
  if (open.value) close(true)
  else void pickProject()
}

function onProjectKey(event: KeyboardEvent) {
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
    <div class="vs-seg" role="group" :aria-label="label('版本', 'Version')">
      <button
        type="button"
        class="vs-seg__item"
        :aria-current="inGroup ? 'true' : undefined"
        :aria-disabled="groupReason ? 'true' : undefined"
        :title="groupReason ?? undefined"
        @click="pickGroup"
      >
        {{ label('群組', 'Group') }}
      </button>
      <button
        ref="projectEl"
        type="button"
        class="vs-seg__item"
        :aria-current="inProject ? 'true' : undefined"
        :aria-disabled="projectReason ? 'true' : undefined"
        :aria-haspopup="isMenu ? 'menu' : undefined"
        :aria-expanded="isMenu ? open : undefined"
        :aria-controls="isMenu && open ? `${uid}-menu` : undefined"
        :title="projectReason ?? undefined"
        @click="onProjectClick"
        @keydown="onProjectKey"
      >
        {{ label('專案', 'Project') }}
      </button>
    </div>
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
.vs { position: relative; display: flex; flex: none; }
.vs-seg {
  display: flex;
  flex: 1 1 auto;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-1);
}
.vs-seg__item {
  flex: 1 1 0;
  height: var(--control-xs);
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  transition: background var(--dur-snap) var(--ease-out);
}
.vs-seg__item:hover { background: var(--surface-0); }
.vs-seg__item[aria-current='true'] {
  border-color: var(--accent-text);
  background: var(--accent-tint);
  color: var(--ink);
  font-weight: 600;
  cursor: default;
}
.vs-seg__item[aria-disabled='true'] { color: var(--ink-disabled); cursor: not-allowed; }
.vs-seg__item:focus-visible,
.vs-menu__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.vs-menu {
  position: absolute;
  bottom: calc(100% + 4px);
  left: 0;
  max-width: 100%;
  box-sizing: border-box;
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
  display: block;
  flex: none;
  height: var(--control-sm);
  line-height: var(--control-sm);
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
  cursor: pointer;
}
.vs-menu__item:hover { background: var(--surface-0); }
@media (prefers-reduced-motion: reduce) {
  .vs-seg__item { transition: none; }
}
</style>
