<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { colorVar } from '@/db/entityVisual'
import ContextMenu from '@/ui/UiContextMenu.vue'
import NewTypeDialog from '@/components/db/NewTypeDialog.vue'
import type { EffectiveType } from '@/api/world'
import type { MenuItem } from '@/composables/menuModel'
import { useTypeMenu } from '@/composables/useTypeMenu'
import { useLabel } from '@/i18n/label'
import { arrangeTypes } from '@/db/typeOrder'
import { systemTypeTitle } from '@/db/typeTitle'
import { useDbStore } from '@/stores/db'
import { useLastEntryStore } from '@/stores/lastEntry'
import { useSessionStore } from '@/stores/session'
import { useTypeHealthStore } from '@/stores/typeHealth'
import OriginBadge from '@/ui/UiOriginBadge.vue'
import UiButton from '@/ui/UiButton.vue'
import UiIcon from '@/ui/UiIcon.vue'
import UiShapeMark from '@/ui/UiShapeMark.vue'

const db = useDbStore()
const session = useSessionStore()
const lastEntries = useLastEntryStore()
const typeHealth = useTypeHealthStore()
const route = useRoute()
const router = useRouter()
const label = useLabel()

const dialogOpen = ref(false)
const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))
const activeTypeId = computed(() => (typeof route.params.typeId === 'string' ? route.params.typeId : null))
const activeType = computed(() => db.types.find((t) => t.entryType.id === activeTypeId.value) ?? null)
const deletable = computed(() => activeType.value !== null && typeMenu.canDelete(activeType.value))

interface OpenMenu {
  type: EffectiveType
  x: number
  y: number
  /** The row's link, which gets focus back when the menu closes. */
  returnTo: HTMLElement
}

const typeMenu = useTypeMenu()
const menu = ref<OpenMenu | null>(null)
const menuItems = computed(() => (menu.value ? typeMenu.itemsFor(menu.value.type) : []))

// Keeps the Slots sub-page when switching types; other sub-pages are per-entry.
const onSlots = computed(() => route.matched.at(-1)?.path.endsWith('/:typeId/slots') ?? false)

function typeBase(id: string): string {
  return `${prefix.value}/${id}`
}

function typeTo(id: string): string {
  return onSlots.value ? `${typeBase(id)}/slots` : typeBase(id)
}

// Remembers the entry page shown for the active type, so the Slots toggle can return to it.
watch(
  () => route.path,
  () => {
    if (activeTypeId.value && typeof route.params.entryId === 'string') {
      lastEntries.remember(typeBase(activeTypeId.value), route.path)
    }
  },
  { immediate: true },
)

// Off goes to the designer; on returns to the last entry, or the type's entry list.
async function toggleSlots() {
  const id = activeTypeId.value
  if (!id) return
  const base = typeBase(id)
  await router.push(onSlots.value ? (lastEntries.recall(base) ?? base) : `${base}/slots`)
}

const arranged = computed(() => arrangeTypes(db.types))
const isProject = computed(() => session.kind !== 'group')

function inheritedLabel(n: number): string {
  return label(`繼承自群組 ${n} 個`, 'Inherited from the group')
}

function inherited(t: EffectiveType): number {
  return db.inheritedCounts[t.entryType.id] ?? 0
}

function isActive(t: EffectiveType): boolean {
  return activeTypeId.value === t.entryType.id
}

async function onCreated(typeId: string) {
  dialogOpen.value = false
  await db.refresh()
  await router.push(typeBase(typeId))
}

function openMenu(type: EffectiveType, returnTo: HTMLElement, pointer?: { x: number; y: number }) {
  if (menu.value?.type.entryType.id === type.entryType.id) return
  // A keyboard-invoked contextmenu event reports (0, 0); anchor to the row then.
  const rect = returnTo.getBoundingClientRect()
  const at = pointer && (pointer.x || pointer.y) ? pointer : { x: rect.left + 16, y: rect.bottom }
  menu.value = { type, x: at.x, y: at.y, returnTo }
}

function rowLink(row: EventTarget | null): HTMLElement {
  const el = row as HTMLElement
  return el.querySelector<HTMLElement>('a') ?? el
}

function onRowContext(event: MouseEvent, type: EffectiveType) {
  event.preventDefault()
  openMenu(type, rowLink(event.currentTarget), { x: event.clientX, y: event.clientY })
}

function onRowKey(event: KeyboardEvent, type: EffectiveType) {
  if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
  event.preventDefault()
  openMenu(type, rowLink(event.currentTarget))
}

function onMenuDismiss(returnFocus: boolean) {
  const open = menu.value
  menu.value = null
  if (!returnFocus || !open) return
  void nextTick(() => {
    if (open.returnTo.isConnected) open.returnTo.focus()
  })
}

async function onMenuSelect(item: MenuItem) {
  const open = menu.value
  menu.value = null
  if (!open) return
  await item.run()
  if (open.returnTo.isConnected) open.returnTo.focus()
}

function deleteActive() {
  const type = activeType.value
  if (type) void typeMenu.removeType(type)
}
</script>

<template>
  <div class="cat-root dbs">
    <div class="dbs__head">
      <h2 class="dbs__title">{{ label('設定庫', 'DB') }}</h2>
    </div>
    <nav class="dbs__nav" :aria-label="label('類型', 'Types')">
      <ul class="dbs__list">
        <li
          v-for="(t, index) in arranged.types"
          :key="t.entryType.id"
          :class="{ 'dbs__item--divided': index === arranged.pinnedCount && arranged.pinnedCount > 0 }"
          @contextmenu="onRowContext($event, t)"
          @keydown="onRowKey($event, t)"
        >
          <RouterLink v-slot="{ href, navigate }" :to="typeTo(t.entryType.id)" custom>
            <a
              :href="href"
              class="dbs__row"
              :aria-current="isActive(t) ? 'page' : undefined"
              @click="navigate"
            >
              <UiShapeMark :shape="t.entryType.shape" :color="colorVar(t.entryType.color)" />
              <span class="dbs__name">{{ systemTypeTitle(t.entryType, label) }}</span>
              <template v-if="isProject">
                <span class="dbs__tally">
                  <template v-if="inherited(t) > 0">
                    <span class="dbs__inherited" :title="inheritedLabel(inherited(t))">
                      <UiIcon name="arrow-down" :size="11" :label="label('從群組繼承', 'Inherited from group')" />
                      {{ inherited(t) }}
                    </span>
                    <span class="dbs__sep" aria-hidden="true">|</span>
                  </template>
                  <span class="dbs__count">{{ db.counts[t.entryType.id] ?? 0 }}</span>
                </span>
              </template>
              <template v-else>
                <OriginBadge v-if="t.source === 'group'" origin="group" :title="label('群組類型', 'Group type')" />
                <span class="dbs__count">{{ db.counts[t.entryType.id] ?? 0 }}</span>
                <span
                  v-if="inherited(t) > 0"
                  class="dbs__inherited"
                  role="img"
                  :aria-label="inheritedLabel(inherited(t))"
                  :title="inheritedLabel(inherited(t))"
                >
                  <UiIcon name="arrow-down" :size="11" />
                  {{ inherited(t) }}
                </span>
              </template>
            </a>
          </RouterLink>
        </li>
      </ul>
      <ul v-if="typeHealth.health.total > 0" class="dbs__list">
        <li>
          <RouterLink v-slot="{ href, navigate }" :to="`${prefix}/unknown-type`" custom>
            <a
              :href="href"
              class="dbs__row"
              :aria-current="route.path === `${prefix}/unknown-type` ? 'page' : undefined"
              @click="navigate"
            >
              <span class="dbs__name">{{ label('未知類型', 'Unknown type') }}</span>
              <span class="dbs__count">{{ typeHealth.health.total }}</span>
            </a>
          </RouterLink>
        </li>
      </ul>
    </nav>
    <div class="dbs__foot">
      <UiButton @click="dialogOpen = true">
        <UiIcon name="plus" />
        {{ label('新增類型', 'New type') }}
      </UiButton>
      <UiButton :aria-pressed="onSlots" :disabled="!activeTypeId" @click="toggleSlots">
        <UiIcon name="sliders" />
        {{ label('欄位設計', 'Slots') }}
      </UiButton>
      <UiButton v-if="deletable" class="dbs__danger" @click="deleteActive">
        {{ label('刪除類型', 'Delete type') }}
      </UiButton>
    </div>
    <NewTypeDialog :open="dialogOpen" @close="dialogOpen = false" @created="onCreated" />
    <ContextMenu
      v-if="menu && menuItems.length > 0"
      :x="menu.x"
      :y="menu.y"
      :rows="menuItems"
      :label="label('類型選單', 'Type menu')"
      @select="onMenuSelect"
      @dismiss="onMenuDismiss"
    />
  </div>
</template>

<style scoped>
.dbs { display: flex; flex-direction: column; height: 100%; padding: var(--cat-space-4) var(--cat-space-2) var(--cat-space-3); background: var(--cat-panel); }
.dbs__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--cat-space-2); margin: 0 var(--cat-space-2) var(--cat-space-3); }
.dbs__title { margin: 0; font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); }
.dbs__nav { flex: 1 1 auto; min-height: 0; overflow: auto; }
.dbs__list { display: grid; gap: var(--cat-space-1); margin: 0; padding: 0; list-style: none; }
.dbs__row {
  display: flex;
  align-items: center;
  gap: var(--cat-space-2);
  height: var(--cat-control-h);
  padding: 0 var(--cat-space-2);
  color: var(--cat-ink);
  text-decoration: none;
  cursor: pointer;
}
/* Separates the pinned event type from the rest; the first row after it carries the rule. */
.dbs__item--divided { margin-top: var(--cat-space-2); padding-top: var(--cat-space-2); border-top: 1px solid var(--cat-line); }
.dbs__row:hover { background: var(--cat-line-soft); }
.dbs__row:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: -2px; }
/* The open type is inverted, not coloured. */
.dbs__row[aria-current='page'] { background: var(--cat-sel); color: var(--cat-sel-ink); }
.dbs__name { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dbs__inherited,
.dbs__tally,
.dbs__count { opacity: 0.7; font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); font-variant-numeric: tabular-nums; }
.dbs__inherited { display: inline-flex; flex: none; align-items: center; gap: 2px; }
.dbs__tally { display: inline-flex; flex: none; align-items: center; gap: var(--cat-space-1); }
.dbs__foot { display: grid; gap: var(--cat-space-2); padding-top: var(--cat-space-3); border-top: 1px solid var(--cat-ink); }
.dbs__foot > [data-ui^='button'] { width: 100%; }
.dbs__danger { color: var(--cat-danger); }
</style>
