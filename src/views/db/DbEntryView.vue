<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import { useEntryContext } from '@/components/db/entry/entryContext'
import type { DraftField } from '@/components/db/entry/useEntryDraft'
import HandleField from '@/components/db/entry/HandleField.vue'
import NameField from '@/components/db/entry/NameField.vue'
import SlotField from '@/components/slots/SlotField.vue'
import ContextMenu from '@/components/ContextMenu.vue'
import { canResize, fitWidth, gridMetrics, useCellWidth } from '@/components/db/entry/useCellWidth'
import { useMenuItem } from '@/composables/menuModel'
import { useContextMenu } from '@/composables/useContextMenu'
import type { EffectiveEntry, Slot } from '@/api/world'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useLabel } from '@/i18n/label'
import { useDbStore } from '@/stores/db'
import { GRID_EIGHTHS, TIME_SYSTEM_KEY, type RelationOptions, type Value } from '@/db/slots'

const route = useRoute()
const db = useDbStore()
const ctx = useEntryContext()
const label = useLabel()
const typeId = computed(() => String(route.params.typeId))
const entryId = computed(() => String(route.params.entryId))
const entryLookup = computed(() => ({ ...db.lookup, ownerId: entryId.value }))
const entry = computed(() => ctx.entry.value)
const draft = ctx.draft
const identityReadonly = computed(() => entry.value.source !== 'own')
const prefix = computed(() => (route.path.startsWith('/group') ? '/group/db' : '/db'))
const noSlots = computed(() => db.slots[typeId.value]?.length === 0)
const slotsReady = computed(() => db.slots[typeId.value] !== undefined)
const emptyText = computed(() => label('欄位定義條目的資料，新增後才能填寫', 'Fields define what each entry holds'))

function targetName(f: DraftField): string | undefined {
  const target = (f.options as RelationOptions).targetTypeId
  return target ? db.typeById(target)?.entryType.name : undefined
}

// Name and handle save on their own; the layout keeps the header and @mention in step.
function onIdentityChanged(next: EffectiveEntry) {
  ctx.setEntry(next)
  void db.refresh().catch(() => undefined)
}

const handleWarnTick = ref(0)

function onNameChanged(next: EffectiveEntry, warning: string | null) {
  onIdentityChanged(next)
  if (warning) handleWarnTick.value += 1
}

const { tidy, simple, minimal } = useInterfaceLevel()
const sizable = (slot: Slot) => !tidy.value && canResize(slot)

/** Fields that were edited here stay, also when they are empty again. */
const edited = ref(new Set<string>())
watch(entryId, () => (edited.value = new Set()))
function edit(id: string, value: Value) {
  edited.value = new Set(edited.value).add(id)
  ctx.edit(id, value)
}
const isEmpty = (value: unknown) => value == null || value === '' || (Array.isArray(value) && value.length === 0)
const restOpen = ref(false)
/** Fields that say nothing yet. A required one, one the project overrides and the first long text always show. */
const rest = computed(() => {
  if (!simple.value) return []
  const story = draft.fieldList.value.find((f) => f.slot.kind === 'LONG_TEXT')
  return draft.fieldList.value.filter((f) => f !== story && !f.slot.required && f.mode !== 'overridden' && isEmpty(f.value) && !edited.value.has(f.slot.id))
})
const shownFields = computed(() => (restOpen.value && !minimal.value ? draft.fieldList.value : draft.fieldList.value.filter((f) => !rest.value.includes(f))))

const widths = useCellWidth(typeId)
const menuItem = useMenuItem()
watch([typeId, entryId], () => widths.reset())

// A cell spans eighths of the row. Below 640px the grid is one column.
function spanStyle(slot: Slot): Record<string, number> {
  return { '--w': widths.widthOf(slot) }
}

// Dragging the grip changes the slot's width for every entry; the new width is saved on release.
function startDrag(event: PointerEvent, slot: Slot) {
  const grip = event.currentTarget as HTMLElement
  const grid = grip.closest<HTMLElement>('.dbe-entry__grid')
  if (!grid || event.button !== 0) return
  const { unit, gap } = gridMetrics(grid)
  const start = widths.widthOf(slot)
  const x0 = event.clientX
  grip.setPointerCapture(event.pointerId)
  const move = (e: PointerEvent) => {
    const w = start + Math.round((e.clientX - x0) / (unit + gap))
    widths.live.value = { id: slot.id, width: Math.min(GRID_EIGHTHS, Math.max(1, w)) }
  }
  const end = () => {
    grip.removeEventListener('pointermove', move)
    grip.removeEventListener('pointerup', end)
    grip.removeEventListener('pointercancel', end)
    const done = widths.live.value
    if (done && done.id === slot.id && done.width !== start) void widths.save(slot, done.width)
    else widths.live.value = null
  }
  grip.addEventListener('pointermove', move)
  grip.addEventListener('pointerup', end)
  grip.addEventListener('pointercancel', end)
}

function onGripKey(event: KeyboardEvent, slot: Slot) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (step === 0) return
  event.preventDefault()
  const w = Math.min(GRID_EIGHTHS, Math.max(1, widths.widthOf(slot) + step))
  if (w !== widths.widthOf(slot)) void widths.save(slot, w)
}

// The width grip is the menu's keyboard entry and gets focus back when it closes.
const menu = useContextMenu<{ slot: Slot; cell: HTMLElement }>()
const gripOf = (cell: HTMLElement) => cell.querySelector<HTMLElement>('.dbe-entry__grip') ?? cell

// Text fields keep the browser's own menu.
function onCellContext(event: MouseEvent, slot: Slot) {
  const target = event.target as HTMLElement
  if (!sizable(slot) || target.closest('input, textarea, select, [contenteditable="true"]')) return
  const cell = event.currentTarget as HTMLElement
  menu.onContext(event, { slot, cell }, gripOf(cell))
}

function onGripMenuKey(event: KeyboardEvent, slot: Slot) {
  const grip = event.currentTarget as HTMLElement
  menu.onKey(event, { slot, cell: grip.closest<HTMLElement>('.dbe-entry__cell') ?? grip }, grip)
}

const menuItems = computed(() => {
  const open = menu.state.value
  if (!open) return []
  const { slot, cell } = open.subject
  return [
    menuItem('widthAuto', () => widths.save(slot, null), {
      disabledReason: widths.isAuto(slot) ? label('已是自動寬度', 'Already automatic') : undefined,
    }),
    menuItem('widthFit', () => {
      const grid = cell.closest<HTMLElement>('.dbe-entry__grid')
      if (grid) return widths.save(slot, fitWidth(cell, slot.kind, grid))
    }),
  ]
})

</script>

<template>
  <div class="dbe-entry">
    <div class="dbe-entry__identity">
      <NameField
        :key="`name-${entryId}`"
        :entry-id="entryId"
        :name="entry.name"
        :source="entry.source"
        @changed="onNameChanged"
      />
      <HandleField
        v-if="!tidy || ctx.handleConflict.value"
        :key="`handle-${entryId}`"
        :entry-id="entryId"
        :handle="entry.handle"
        :handle-sync="entry.handleSync"
        :handle-conflict="ctx.handleConflict.value"
        :readonly="identityReadonly"
        :warn-tick="handleWarnTick"
        @changed="onIdentityChanged"
      />
    </div>
    <p v-if="ctx.draftLoading.value" class="dbe-entry__status">{{ label('載入中…', 'Loading…') }}</p>
    <template v-else-if="slotsReady">
      <div v-if="noSlots" class="dbe-entry__empty">
        <h2 class="dbe-entry__empty-title">{{ label('這個類型還沒有欄位', 'This type has no fields yet') }}</h2>
        <p class="dbe-entry__empty-text">{{ emptyText }}</p>
        <RouterLink
          :to="`${prefix}/${typeId}/slots`"
          class="nl-btn nl-btn--secondary dbe-entry__empty-link"
        >{{ label('前往欄位設計', 'Slot designer') }}</RouterLink>
      </div>
      <div v-else class="dbe-entry__grid">
        <div
          v-for="f in shownFields"
          :key="f.slot.id"
          :data-slot="f.slot.id"
          class="dbe-entry__cell"
          :class="{ 'dbe-entry__cell--sizable': sizable(f.slot) }"
          :style="spanStyle(f.slot)"
          @focusout="ctx.markTouched(f.slot.id)"
          @contextmenu="onCellContext($event, f.slot)"
        >
          <SlotField
            :label="f.slot.name"
            :kind="f.slot.kind"
            :options="f.options"
            :model-value="f.value"
            :state="f.mode"
            :required="f.slot.required"
            :project="f.slot.origin === 'project'"
            :slot-overridden="f.slot.origin === 'overridden'"
            :timeline="f.slot.systemKey === TIME_SYSTEM_KEY"
            :lookup="entryLookup"
            :relation-target-name="f.slot.kind === 'RELATION' ? targetName(f) : undefined"
            :error="ctx.shownErrors.value[f.slot.id] ?? null"
            @update:model-value="edit(f.slot.id, $event)"
            @override="draft.override(f.slot.id)"
            @revert="draft.revert(f.slot.id)"
          />
          <p v-if="draft.isReverted(f.slot.id)" class="nl-help dbe-entry__revert">{{ label('儲存後套用群組值', 'Applies on save') }}</p>
          <span
            v-if="sizable(f.slot)"
            class="dbe-entry__grip"
            role="slider"
            tabindex="0"
            :aria-label="label('欄位寬度', 'Field width')"
            aria-valuemin="1"
            :aria-valuemax="GRID_EIGHTHS"
            :aria-valuenow="widths.widthOf(f.slot)"
            :aria-valuetext="`${widths.widthOf(f.slot)}/${GRID_EIGHTHS}`"
            @pointerdown.prevent="startDrag($event, f.slot)"
            @keydown="onGripKey($event, f.slot); onGripMenuKey($event, f.slot)"
          >
            <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M9 3 3 9M9 6.5 6.5 9" /></svg>
          </span>
        </div>
        <button
          v-if="rest.length > 0 && !minimal"
          type="button"
          class="nl-btn nl-btn--ghost nl-btn--sm dbe-entry__rest"
          :aria-expanded="restOpen"
          @click="restOpen = !restOpen"
        >
          <component :is="restOpen ? ChevronDown : ChevronRight" :size="14" aria-hidden="true" />
          {{ restOpen ? label('收起空的欄位', 'Fold empty fields') : label(`其他 ${rest.length} 個欄位`, `${rest.length} more fields`) }}
        </button>
      </div>
    </template>
    <ContextMenu
      v-if="menu.state.value"
      :anchor="menu.state.value.anchor"
      :rows="menuItems"
      :label="label('欄位寬度選單', 'Field width menu')"
      @select="menu.select"
      @dismiss="menu.dismiss"
    />
  </div>
</template>

<style scoped>
.dbe-entry {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  container-type: inline-size;
}
.dbe-entry__identity {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4) var(--space-5);
  padding-bottom: var(--space-4);
  border-bottom: 1px solid var(--border);
}
.dbe-entry__status {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 48px 16px;
  color: var(--ink-muted);
  font-size: 13px;
}
.dbe-entry__grid {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: var(--space-4) var(--space-5);
}
.dbe-entry__empty {
  display: grid;
  justify-items: start;
  gap: 8px;
  padding: 24px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-lg);
}
.dbe-entry__empty-title { margin: 0; color: var(--ink); font-size: 15px; font-weight: 600; }
.dbe-entry__empty-text { margin: 0; color: var(--ink-muted); font-size: 13px; }
.dbe-entry__empty-link { margin-top: 4px; text-decoration: none; }
.dbe-entry__revert { margin: 4px 0 0; }
.dbe-entry__rest { grid-column: 1 / -1; justify-self: start; }
.dbe-entry__cell { position: relative; min-width: 0; grid-column: span var(--w, 4); }
/* The grip takes the field's bottom-right corner, so that corner is square. */
.dbe-entry__cell--sizable :deep(.nl-input) { border-bottom-right-radius: 0; }
.dbe-entry__grip {
  position: absolute;
  right: 0;
  bottom: 0;
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  color: var(--ink-muted);
  cursor: ew-resize;
  opacity: 0.35;
  touch-action: none;
}
.dbe-entry__cell:hover .dbe-entry__grip,
.dbe-entry__grip:hover,
.dbe-entry__grip:focus-visible { opacity: 1; }
.dbe-entry__grip:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.dbe-entry__grip svg { width: 10px; height: 10px; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linecap: round; }
@media (prefers-reduced-motion: no-preference) { .dbe-entry__grip { transition: opacity 120ms; } }
@container (max-width: 640px) {
  .dbe-entry__grid, .dbe-entry__identity { grid-template-columns: minmax(0, 1fr); }
  .dbe-entry__cell { grid-column: auto; }
  .dbe-entry__grip { display: none; }
}
</style>
