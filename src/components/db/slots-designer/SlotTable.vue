<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronUp } from 'lucide-vue-next'
import { SLOT_KIND_LABELS, USER_SLOT_KINDS } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { isFixedRow, isTimelineRow, type DraftRow } from './useSlotsDraft'
import { describeOptions } from './describeOptions'
import OriginBadge from '@/components/OriginBadge.vue'

const props = defineProps<{
  rows: DraftRow[]
  selectedKey: string | null
  errors: Record<string, string>
  typeNames: Record<string, string>
  disabled?: boolean
  /** Project window on a group type: group rows can be overridden and overrides reverted. */
  canOverride?: boolean
}>()

const emit = defineEmits<{
  select: [key: string]
  move: [key: string, delta: number]
  override: [key: string]
  revert: [key: string]
}>()

const label = useLabel()

const kinds = USER_SLOT_KINDS
const body = ref<HTMLElement | null>(null)
const movable = computed(() => props.rows.filter((row) => !isFixedRow(row)))

function canMoveUp(row: DraftRow): boolean {
  return movable.value[0]?.key !== row.key
}

function canMoveDown(row: DraftRow): boolean {
  return movable.value.at(-1)?.key !== row.key
}

// Row click selects the slot, except when the press lands on another control (move, etc.).
function onRowClick(event: MouseEvent, key: string) {
  const control = (event.target as Element | null)?.closest('button, input, select, textarea, a')
  if (control && !control.classList.contains('st__name')) return
  emit('select', key)
}

function focusRow(key: string) {
  const index = props.rows.findIndex((row) => row.key === key)
  body.value?.querySelectorAll<HTMLButtonElement>('.st__name')[index]?.focus()
}

defineExpose({ focusRow })
</script>

<template>
  <div class="st">
    <div class="st__wrap">
      <table class="st__table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">{{ label('名稱', 'NAME') }}</th>
            <th scope="col" role="columnheader">{{ label('類型', 'TYPE') }}</th>
            <th scope="col" role="columnheader">{{ label('設定', 'OPTIONS') }}</th>
            <th scope="col" role="columnheader">{{ label('必填', 'Required') }}</th>
            <th scope="col" role="columnheader">{{ label('列表顯示', 'Show in list') }}</th>
            <th scope="col" role="columnheader"><span class="st__sr">{{ label('排序', 'Order') }}</span></th>
          </tr>
        </thead>
        <tbody ref="body" role="rowgroup">
          <tr
            v-for="row in rows"
            :key="row.key"
            :aria-current="row.key === selectedKey ? 'true' : undefined"
            role="row"
            :class="{ 'st__row--selected': row.key === selectedKey, 'st__row--invalid': errors[row.key] }"
            @click="onRowClick($event, row.key)"
          >
            <td role="cell">
              <button type="button" class="st__name" :aria-invalid="errors[row.key] ? 'true' : undefined">
                {{ row.name }}
              </button>
              <OriginBadge v-if="isTimelineRow(row)" origin="timeline" class="st__origin" />
              <OriginBadge v-else-if="row.origin === 'group'" origin="group" class="st__origin" />
              <OriginBadge v-else-if="row.origin !== 'own' && row.origin !== 'overridden'" origin="project" class="st__origin" />
              <span v-else-if="row.origin === 'overridden'" class="nl-tag st__origin st__origin--overridden">{{ label('欄位已覆寫', 'Slot overridden') }}</span>
            </td>
            <td role="cell" class="st__kind-cell"><span class="st__kind">{{ SLOT_KIND_LABELS[row.kind] }}</span></td>
            <td role="cell" class="st__options">{{ describeOptions(row.kind, row.options, label, typeNames) }}</td>
            <td role="cell" class="st__flag">
              <span class="st__cell-label" aria-hidden="true">{{ label('必填', 'Required') }}</span>
              <template v-if="row.required">
                <span class="st__check" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7" /></svg></span><span class="st__sr">{{ label('是', 'Yes') }}</span>
              </template>
              <template v-else>
                <span class="st__dash" aria-hidden="true">—</span><span class="st__sr">{{ label('否', 'No') }}</span>
              </template>
            </td>
            <td role="cell" class="st__flag">
              <span class="st__cell-label" aria-hidden="true">{{ label('列表顯示', 'Show in list') }}</span>
              <template v-if="row.showInList">
                <span class="st__check" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7" /></svg></span><span class="st__sr">{{ label('是', 'Yes') }}</span>
              </template>
              <template v-else>
                <span class="st__dash" aria-hidden="true">—</span><span class="st__sr">{{ label('否', 'No') }}</span>
              </template>
            </td>
            <td role="cell" class="st__order">
              <div v-if="canOverride && row.origin === 'group' && !isTimelineRow(row)">
                <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" :disabled="disabled" @click="emit('override', row.key)">{{ label('覆寫', 'Override') }}</button>
              </div>
              <div v-else-if="canOverride && row.origin === 'overridden'">
                <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" :disabled="disabled" @click="emit('revert', row.key)">{{ label('還原為群組', 'Revert to group') }}</button>
              </div>
              <div v-else-if="!isFixedRow(row)" class="st__move">
                <button
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs st__icon"
                  :aria-label="label('上移', 'Move up')"
                  :disabled="disabled || !canMoveUp(row)"
                  @click="emit('move', row.key, -1)"
                >
                  <ChevronUp aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="nl-btn nl-btn--ghost nl-btn--xs st__icon"
                  :aria-label="label('下移', 'Move down')"
                  :disabled="disabled || !canMoveDown(row)"
                  @click="emit('move', row.key, 1)"
                >
                  <ChevronDown aria-hidden="true" />
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="st__kinds">
      <h2 class="nl-label">{{ label('可用的欄位類型', 'Slot types') }}</h2>
      <ul class="st__pills">
        <li v-for="kind in kinds" :key="kind">
          <span class="nl-pill st__pill">{{ SLOT_KIND_LABELS[kind] }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.st {
  display: grid;
  container-type: inline-size;
  gap: var(--space-4);
  min-width: 0;
}
.st__wrap {
  overflow-x: auto;
  padding: 4px 12px 12px;
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  box-shadow: var(--shadow-md);
}
.st__table {
  width: 100%;
  min-width: 400px;
  border-collapse: collapse;
  font-size: 13px;
}
.st__table th {
  padding: 4px 8px;
  border-bottom: 1px solid var(--border);
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 400;
  line-height: 16px;
  text-align: left;
  white-space: nowrap;
}
.st__table td {
  height: 36px;
  padding: 0 8px;
  border-bottom: 1px solid var(--border);
  vertical-align: middle;
}
.st__table tbody tr:last-child td {
  border-bottom: 0;
}
.st__table tbody tr {
  cursor: pointer;
}
.st__row--selected td {
  background: var(--accent-tint);
}
.st__name {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
}
.st__origin {
  margin-left: var(--space-2);
}
/* Dashed outline so the overridden tag differs in shape, not only in text. */
.st__origin--overridden {
  border-style: dashed;
  border-color: var(--border-strong);
}
/* The message goes to the status-bar toast; the row only keeps a border and aria-invalid. */
.st__row--invalid td:first-child {
  box-shadow: inset 2px 0 0 var(--danger);
}
.st__options {
  color: var(--ink-muted);
}
.st__check {
  display: flex;
  color: var(--accent-text);
}
.st__dash {
  color: var(--ink-disabled);
}
.st__kind {
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  letter-spacing: 0.04em;
}
.st__move {
  display: flex;
  gap: 2px;
  justify-content: flex-end;
}
.st__icon {
  width: 24px;
  padding: 0;
}
/* Shown only in stacked rows, where the column headers are hidden. */
.st__cell-label {
  display: none;
  color: var(--ink-muted);
  font-size: 12px;
}
/* Narrower than the table's least width, each slot stacks: name and type, options, then the two flags and the order buttons. */
@container (max-width: 423px) {
  .st__table,
  .st__table tbody { display: block; min-width: 0; }
  .st__table thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
  .st__table tr {
    display: grid;
    grid-template-columns: auto auto minmax(0, 1fr);
    align-items: center;
    gap: var(--space-1) var(--space-3);
    padding: var(--space-2) 0;
    border-bottom: 1px solid var(--border);
  }
  .st__table tbody tr:last-child { border-bottom: 0; }
  .st__table td {
    display: block;
    height: auto;
    padding: 0;
    border-bottom: 0;
  }
  .st__table tr > td:first-child { grid-column: 1 / 3; }
  .st__table td.st__kind-cell { grid-column: 3; justify-self: end; }
  .st__table td.st__options { grid-column: 1 / -1; }
  .st__table td.st__flag { display: flex; align-items: center; gap: var(--space-1); }
  .st__table td.st__order { grid-column: 3; justify-self: end; }
  .st__cell-label { display: inline; }
  .st__row--selected { background: var(--accent-tint); }
}
.st__kinds {
  display: grid;
  gap: var(--space-2);
}
.st__kinds h2 {
  margin: 0;
}
.st__pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.st__pill {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.02em;
}
.st__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
