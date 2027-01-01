<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowDown, Ellipsis, Plus, SlidersHorizontal } from 'lucide-vue-next'
import EntityShape from '@/components/db/EntityShape.vue'
import ItemRow from '@/components/ItemRow.vue'
import ContextMenu from '@/components/ContextMenu.vue'
import HoverTip from '@/components/HoverTip.vue'
import NewTypeDialog from '@/components/db/NewTypeDialog.vue'
import type { EffectiveType } from '@/api/world'
import { useContextMenu } from '@/composables/useContextMenu'
import { useTypeMenu } from '@/composables/useTypeMenu'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useLabel } from '@/i18n/label'
import { arrangeTypes } from '@/db/typeOrder'
import { systemTypeTitle } from '@/db/typeTitle'
import { useDbStore } from '@/stores/db'
import { useLastEntryStore } from '@/stores/lastEntry'
import { useSessionStore } from '@/stores/session'
import { useTypeHealthStore } from '@/stores/typeHealth'
import OriginBadge from '@/components/OriginBadge.vue'

const db = useDbStore()
const session = useSessionStore()
const lastEntries = useLastEntryStore()
const typeHealth = useTypeHealthStore()
const route = useRoute()
const router = useRouter()
const label = useLabel()
const { simple } = useInterfaceLevel()
const toolsOpen = ref(false)

const dialogOpen = ref(false)
const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))
const activeTypeId = computed(() => (typeof route.params.typeId === 'string' ? route.params.typeId : null))
const activeType = computed(() => db.types.find((t) => t.entryType.id === activeTypeId.value) ?? null)

const typeMenu = useTypeMenu()
// The button always shows. A reason dims it and goes in the tip; a click still explains through the toast.
const deleteReason = computed(() =>
  activeType.value ? typeMenu.deleteReasonOf(activeType.value) : label('請先選擇類型', 'Select a type first'),
)
// Focus goes back to the row's link when the menu closes.
const menu = useContextMenu<EffectiveType>()
const menuItems = computed(() => (menu.state.value ? typeMenu.itemsFor(menu.state.value.subject) : []))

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

function rowLink(row: EventTarget | null): HTMLElement {
  const el = row as HTMLElement
  return el.querySelector<HTMLElement>('a') ?? el
}

function onRowContext(event: MouseEvent, type: EffectiveType) {
  menu.onContext(event, type, rowLink(event.currentTarget))
}

function onRowKey(event: KeyboardEvent, type: EffectiveType) {
  menu.onKey(event, type, rowLink(event.currentTarget))
}

function deleteActive() {
  const type = activeType.value
  if (type) void typeMenu.removeType(type)
}
</script>

<template>
  <div class="dbs">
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
            <ItemRow
              class="dbs__row"
              as="a"
              :href="href"
              :name="systemTypeTitle(t.entryType, label)"
              :aria-current="isActive(t) ? 'page' : undefined"
              @click="navigate"
            >
              <template #leading><EntityShape :shape="t.entryType.shape" :color="t.entryType.color" /></template>
              <template #trailing>
                <template v-if="isProject">
                  <span class="dbs__tally">
                    <template v-if="inherited(t) > 0">
                      <span class="dbs__inherited" :title="inheritedLabel(inherited(t))">
                        <ArrowDown role="img" :aria-label="label('從群組繼承', 'Inherited from group')" :size="11" />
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
                    <ArrowDown aria-hidden="true" :size="11" />
                    {{ inherited(t) }}
                  </span>
                </template>
              </template>
            </ItemRow>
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
      <button v-if="simple" type="button" class="nl-btn nl-btn--secondary" :aria-expanded="toolsOpen" @click="toolsOpen = !toolsOpen">
        <Ellipsis aria-hidden="true" />
        {{ label('管理類型與欄位', 'Manage types and slots') }}
      </button>
      <template v-if="!simple || toolsOpen">
        <button type="button" class="nl-btn nl-btn--secondary" @click="dialogOpen = true">
          <Plus aria-hidden="true" />
          {{ label('新增類型', 'New type') }}
        </button>
        <button
          type="button"
          class="nl-btn nl-btn--secondary"
          :aria-pressed="onSlots"
          :disabled="!activeTypeId"
          @click="toggleSlots"
        >
          <SlidersHorizontal aria-hidden="true" />
          {{ label('欄位設計', 'Slots') }}
        </button>
        <HoverTip :text="deleteReason">
          <button
            type="button"
            class="nl-btn nl-btn--secondary dbs__danger"
            :class="{ 'dbs__danger--off': deleteReason }"
            :aria-disabled="deleteReason ? 'true' : undefined"
            @click="deleteActive"
          >
            {{ label('刪除類型', 'Delete type') }}
          </button>
        </HoverTip>
      </template>
    </div>
    <NewTypeDialog :open="dialogOpen" @close="dialogOpen = false" @created="onCreated" />
    <ContextMenu
      v-if="menu.state.value && menuItems.length > 0"
      :anchor="menu.state.value.anchor"
      :rows="menuItems"
      :label="label('類型選單', 'Type menu')"
      @select="menu.select"
      @dismiss="menu.dismiss"
    />
  </div>
</template>

<style scoped>
.dbs {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: var(--space-4) var(--space-2) var(--space-3);
}
.dbs__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 8px 12px;
}
.dbs__title {
  margin: 0;
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
}
.dbs__nav {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}
/* The column may be narrower than a long name, which then shortens instead of widening every row. */
.dbs__list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--row-gap);
  margin: 0;
  padding: 0;
  list-style: none;
}
/* Separates the pinned event type from the rest; the first row after it carries the rule. */
.dbs__item--divided {
  margin-top: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--border);
}
.dbs__inherited {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dbs__tally {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dbs__sep { color: var(--ink-muted); }
.dbs__count {
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dbs__foot {
  display: grid;
  gap: var(--space-2);
  padding-top: var(--space-3);
  border-top: 1px solid var(--border);
}
.dbs__foot .nl-btn {
  justify-content: center;
  width: 100%;
  text-decoration: none;
}
.dbs__foot .nl-btn svg { margin-right: 4px; }
.dbs__foot .nl-btn[aria-pressed='true'] { background: var(--accent-tint); color: var(--accent-text); border-color: var(--accent-text); }
.dbs__foot .nl-btn.dbs__danger { color: var(--danger); }
.dbs__foot .nl-btn.dbs__danger--off { opacity: 0.5; cursor: not-allowed; }
</style>
