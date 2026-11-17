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
  <div v-if="mode" ref="rootEl" class="cat-root vs">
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
      data-layered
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
.vs { position: relative; display: flex; flex: none; background: transparent; }
.vs-seg { display: flex; flex: 1 1 auto; border: 1px solid var(--cat-ink); border-radius: var(--cat-radius); }
.vs-seg__item {
  flex: 1 1 0;
  height: 28px;
  padding: 0 var(--cat-space-2);
  border: 0;
  background: transparent;
  color: var(--cat-ink);
  font: 500 var(--cat-text-sm) / 1 var(--cat-font-sans);
  white-space: nowrap;
  cursor: pointer;
}
.vs-seg__item + .vs-seg__item { border-left: 1px solid var(--cat-line-soft); }
.vs-seg__item:hover { background: var(--cat-line-soft); }
/* The version you are in is inverted and bold, not coloured. */
.vs-seg__item[aria-current='true'] { background: var(--cat-sel); color: var(--cat-sel-ink); font-weight: 700; cursor: default; }
.vs-seg__item[aria-disabled='true'] { color: var(--cat-sub); cursor: not-allowed; }
.vs-seg__item:focus-visible,
.vs-menu__item:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
/* Opened over the page, on purpose. */
.vs-menu {
  position: absolute;
  top: calc(100% + var(--cat-space-1));
  left: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  min-width: 160px;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
}
.vs-menu__item {
  display: flex;
  align-items: center;
  height: var(--cat-control-h);
  padding: 0 var(--cat-space-3);
  border: 0;
  background: transparent;
  color: var(--cat-ink);
  font: 400 var(--cat-text-md) / 1 var(--cat-font-sans);
  white-space: nowrap;
  text-align: left;
  cursor: pointer;
}
.vs-menu__item + .vs-menu__item { border-top: 1px solid var(--cat-line-soft); }
.vs-menu__item:hover { background: var(--cat-line-soft); }
</style>
