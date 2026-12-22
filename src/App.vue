<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import AppShell from '@/components/shell/AppShell.vue'
import BackdropLayer from '@/components/shell/BackdropLayer.vue'
import CommandPalette from '@/components/palette/CommandPalette.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import IconTip from '@/components/IconTip.vue'
import SidebarFoot from '@/components/shell/SidebarFoot.vue'
import StatusMessage from '@/components/StatusMessage.vue'
import { useKeybindShortcut, useShortcut } from '@/composables/useShortcut'
import { useUndo } from '@/composables/useUndo'
import { setPickerKeyMap } from '@/mention/pickerKeys'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { type KeybindAction, PAGE_SWITCH_ACTIONS, type PageSwitchAction, UNDO_ACTIONS, useKeybindsStore } from '@/stores/keybinds'
import { useConfirmStore } from '@/stores/confirm'
import { useInspectorStore } from '@/stores/inspector'
import { usePageStatusStore } from '@/stores/pageStatus'
import { usePaletteStore } from '@/stores/palette'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useTypeHealthStore } from '@/stores/typeHealth'
import { useUndoStore } from '@/stores/undo'
import { currentNavId, navigationFor } from '@/shell/navigation'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const dirty = useDirtyStore()
const db = useDbStore()
const settings = useSettingsStore()
const palette = usePaletteStore()
const keybinds = useKeybindsStore()
const confirm = useConfirmStore()
const typeHealth = useTypeHealthStore()
const pageStatus = usePageStatusStore()
const inspector = useInspectorStore()
const undo = useUndoStore()
const runUndo = useUndo()

onMounted(() => {
  void settings.load()
  void keybinds.load()
})

watch(() => keybinds.keyMap, (map) => setPickerKeyMap(map), { immediate: true })

const sessionlessIds = ['projects', 'global-settings']
/** Focus hides the shell only on a scene route, where the focus overlay is shown. */
const focusing = computed(() => route.query.mode === 'focus' && route.path.startsWith('/write/'))
const nav = computed(() => {
  const full = navigationFor(session.scope)
  if (session.hasSession) return full
  return { top: [], bottom: full.bottom.filter((i) => sessionlessIds.includes(i.id)) }
})
const current = computed(() => currentNavId(session.scope, route.path))
// The version switch belongs to pages with a DB or a timeline/graph counterpart; Write has none.
const versionSwitchPages = ['db', 'timeline', 'graph']

// A different open file means different DB data.
watch(
  () => session.info?.id,
  () => db.reset(),
)

// Each new session checks its entry types once. A group window has no project entries to check.
watch(
  () => session.info,
  (info) => {
    if (info?.kind === 'project') void typeHealth.checkOnOpen()
    else typeHealth.reset()
  },
  { immediate: true },
)

function openPalette() {
  palette.toggle()
}

function navigate(id: string) {
  const item = [...nav.value.top, ...nav.value.bottom].find((i) => i.id === id)
  if (item) void router.push(item.to)
}

/** Ctrl+1 to Ctrl+5 follow the nav rail; a confirmation keeps its own keys. */
function switchPage(action: KeybindAction, event: KeyboardEvent) {
  const item = nav.value.top[PAGE_SWITCH_ACTIONS.indexOf(action as PageSwitchAction)]
  if (!item || dirty.confirmOpen || confirm.request || palette.isOpen) return
  event.preventDefault()
  navigate(item.id)
}

// Each action on the project's data belongs to the page it was made on, so undo can go back there.
watch([() => route.fullPath, () => session.info?.id], () => undo.visit(route.fullPath), { immediate: true })

const TEXT_FIELD = 'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"])'

/** A text field undoes its own text. Everywhere else the key takes back the last action on the data. */
function onUndoKey(action: KeybindAction, event: KeyboardEvent) {
  if (event.target instanceof Element && event.target.closest(TEXT_FIELD)) return
  if (dirty.confirmOpen || confirm.request || palette.isOpen) return
  event.preventDefault()
  if (!event.repeat) void runUndo(action === 'redo')
}

useKeybindShortcut(UNDO_ACTIONS, onUndoKey)
useShortcut('mod+k', openPalette)
useKeybindShortcut(PAGE_SWITCH_ACTIONS, switchPage)
</script>

<template>
  <BackdropLayer />
  <IconTip />
  <AppShell
    :nav-top="nav.top"
    :nav-bottom="nav.bottom"
    :current="current"
    :saved="!dirty.isDirty"
    :window-kind="session.kind ?? undefined"
    :project-name="session.title"
    :focus="focusing"
    :show-sidebar="route.meta.sidebar === true"
    :inspector-persistent="settings.inspectorPersistent"
    :inspector-content="inspector.hasContent"
    :status-items="pageStatus.statusItems"
    @navigate="navigate"
    @search="openPalette"
    @close-inspector="inspector.close()"
  >
    <RouterView :key="undo.generation" />
    <template v-if="versionSwitchPages.includes(current)" #sidebar-foot>
      <SidebarFoot />
    </template>
    <template #status-end>
      <StatusMessage />
    </template>
  </AppShell>
  <ConfirmDialog />
  <CommandPalette />
</template>
