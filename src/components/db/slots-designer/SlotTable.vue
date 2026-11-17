<script setup lang="ts">
import { computed, ref } from 'vue'
import { SLOT_KIND_LABELS, USER_SLOT_KINDS } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { isFixedRow, isTimelineRow, type DraftRow } from './useSlotsDraft'
import { describeOptions } from './describeOptions'
import OriginBadge from '@/ui/UiOriginBadge.vue'
import UiButton from '@/ui/UiButton.vue'
import UiIconButton from '@/ui/UiIconButton.vue'
import UiTag from '@/ui/UiTag.vue'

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
  <div class="cat-root st">
    <div class="st__wrap">
      <table class="st__table">
        <thead>
          <tr>
            <th scope="col">{{ label('名稱', 'NAME') }}</th>
            <th scope="col">{{ label('類型', 'TYPE') }}</th>
            <th scope="col">{{ label('設定', 'OPTIONS') }}</th>
            <th scope="col">{{ label('必填', 'Required') }}</th>
            <th scope="col">{{ label('列表顯示', 'Show in list') }}</th>
            <th scope="col"><span class="st__sr">{{ label('排序', 'Order') }}</span></th>
          </tr>
        </thead>
        <tbody ref="body">
          <tr
            v-for="row in rows"
            :key="row.key"
            :aria-current="row.key === selectedKey ? 'true' : undefined"
            :class="{ 'st__row--selected': row.key === selectedKey }"
            @click="onRowClick($event, row.key)"
          >
            <td>
              <button type="button" class="st__name">
                {{ row.name }}
              </button>
              <OriginBadge v-if="isTimelineRow(row)" origin="timeline" class="st__origin" />
              <OriginBadge v-else-if="row.origin === 'group'" origin="group" class="st__origin" />
              <OriginBadge v-else-if="row.origin !== 'own' && row.origin !== 'overridden'" origin="project" class="st__origin" />
              <UiTag v-else-if="row.origin === 'overridden'" class="st__origin st__origin--overridden">{{ label('欄位已覆寫', 'Slot overridden') }}</UiTag>
              <span v-if="errors[row.key]" class="st__error">{{ errors[row.key] }}</span>
            </td>
            <td><span class="st__kind">{{ SLOT_KIND_LABELS[row.kind] }}</span></td>
            <td class="st__options">{{ describeOptions(row.kind, row.options, label, typeNames) }}</td>
            <td>
              <template v-if="row.required">
                <span class="st__check" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7" /></svg></span><span class="st__sr">{{ label('是', 'Yes') }}</span>
              </template>
              <template v-else>
                <span class="st__dash" aria-hidden="true">—</span><span class="st__sr">{{ label('否', 'No') }}</span>
              </template>
            </td>
            <td>
              <template v-if="row.showInList">
                <span class="st__check" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7" /></svg></span><span class="st__sr">{{ label('是', 'Yes') }}</span>
              </template>
              <template v-else>
                <span class="st__dash" aria-hidden="true">—</span><span class="st__sr">{{ label('否', 'No') }}</span>
              </template>
            </td>
            <td>
              <div v-if="canOverride && row.origin === 'group' && !isTimelineRow(row)">
                <UiButton :disabled="disabled" @click="emit('override', row.key)">{{ label('覆寫', 'Override') }}</UiButton>
              </div>
              <div v-else-if="canOverride && row.origin === 'overridden'">
                <UiButton variant="ghost" :disabled="disabled" @click="emit('revert', row.key)">{{ label('還原為群組', 'Revert to group') }}</UiButton>
              </div>
              <div v-else-if="!isFixedRow(row)" class="st__move">
                <UiIconButton icon="chevron-up" :label="label('上移', 'Move up')" :disabled="disabled || !canMoveUp(row)" @click="emit('move', row.key, -1)" />
                <UiIconButton icon="chevron-down" :label="label('下移', 'Move down')" :disabled="disabled || !canMoveDown(row)" @click="emit('move', row.key, 1)" />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="st__kinds">
      <h2 class="st__heading">{{ label('可用的欄位類型', 'Slot types') }}</h2>
      <ul class="st__pills">
        <li v-for="kind in kinds" :key="kind">
          <UiTag class="st__pill">{{ SLOT_KIND_LABELS[kind] }}</UiTag>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.st { display: grid; gap: var(--cat-space-4); min-width: 0; background: transparent; }
.st__wrap { overflow-x: auto; border: 1px solid var(--cat-ink); background: var(--cat-panel); }
.st__table { width: 100%; min-width: 640px; border-collapse: collapse; }
.st__table th { padding: var(--cat-space-2); border-bottom: 1px solid var(--cat-ink); color: var(--cat-sub); font: 500 var(--cat-text-sm) / 1.3 var(--cat-font-mono); text-align: left; white-space: nowrap; }
.st__table td { height: 40px; padding: 0 var(--cat-space-2); border-bottom: 1px solid var(--cat-line); vertical-align: middle; }
.st__table tbody tr:last-child td { border-bottom: 0; }
.st__table tbody tr { cursor: pointer; }
.st__table tbody tr:hover td { background: var(--cat-line-soft); }
/* The chosen row is inverted, not coloured. */
.st__row--selected td,
.st__row--selected:hover td { background: var(--cat-sel); color: var(--cat-sel-ink); }
.st__name { padding: 0; border: 0; background: transparent; color: inherit; font: 500 var(--cat-text-md) / 1.3 var(--cat-font-sans); text-align: left; cursor: pointer; }
.st__origin { margin-left: var(--cat-space-2); }
/* Dashed outline so the overridden tag differs in shape, not only in text. */
.st__origin--overridden { border-style: dashed; }
.st__error { display: block; margin-top: 2px; color: var(--cat-danger); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.st__options { color: var(--cat-sub); }
.st__row--selected .st__options { color: inherit; }
.st__check { display: flex; }
.st__dash { color: var(--cat-sub); }
.st__row--selected .st__dash { color: inherit; }
.st__kind { font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); letter-spacing: 0.04em; }
.st__move { display: flex; gap: var(--cat-space-1); justify-content: flex-end; }
.st__kinds { display: grid; gap: var(--cat-space-2); }
.st__heading { margin: 0; color: var(--cat-sub); font: 500 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.st__pills { display: flex; flex-wrap: wrap; gap: var(--cat-space-2); margin: 0; padding: 0; list-style: none; }
.st__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
