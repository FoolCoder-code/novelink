<script setup lang="ts">
import { computed } from 'vue'
import type { EffectiveEvent, Lane, Precision, EventDate } from '@/api/timeline'
import { useLabel } from '@/i18n/label'
import { formatDate } from '@/timeline/date'
import { originOf, type TimelineOrigin as Origin } from '@/timeline/origin'
import TimelineOrigin from './TimelineOrigin.vue'

const props = defineProps<{
  items: EffectiveEvent[]
  mode: 'list' | 'table'
  lanes: Lane[]
  selectedId: string | null
  projectScope?: boolean
}>()

const emit = defineEmits<{ select: [item: EffectiveEvent] }>()

const label = useLabel()

const precisionNames = computed<Record<Precision, string>>(() => ({
  year: label('年', 'Year'),
  month: label('月', 'Month'),
  day: label('日', 'Day'),
  hour: label('時', 'Hour'),
}))

function laneName(laneId: string | null): string {
  if (laneId === null) return label('未分軌', 'No lane')
  return props.lanes.find((lane) => lane.id === laneId)?.name ?? ''
}

function dateText(date: EventDate | null, precision: Precision | null): string {
  return date ? formatDate(date, precision) : label('未排程', 'Unscheduled')
}

function originFor(item: EffectiveEvent): Origin | null {
  return originOf(item.source, props.projectScope ?? false)
}
</script>

<template>
  <p v-if="items.length === 0" class="tel__empty">{{ label('沒有符合的事件。', 'No matching events.') }}</p>

  <ul v-else-if="mode === 'list'" class="tel__list">
    <li v-for="item in items" :key="item.event.id">
      <button
        type="button"
        class="tel__row"
        :aria-pressed="item.event.id === selectedId"
        @click="emit('select', item)"
      >
        <span class="tel__title">{{ item.event.title }}</span>
        <span class="tel__meta">{{ laneName(item.event.laneId) }} · {{ dateText(item.event.start, item.event.precision) }}</span>
        <span v-if="originFor(item)" class="tel__origin"><TimelineOrigin :origin="originFor(item)!" with-text /></span>
      </button>
    </li>
  </ul>

  <table v-else class="tel__table">
    <thead>
      <tr>
        <th scope="col">{{ label('標題', 'Title') }}</th>
        <th scope="col">{{ label('軌道', 'Lane') }}</th>
        <th scope="col">{{ label('開始', 'Start') }}</th>
        <th scope="col">{{ label('結束', 'End') }}</th>
        <th scope="col">{{ label('精度', 'Precision') }}</th>
        <th scope="col">{{ label('來源', 'Source') }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="item in items" :key="item.event.id">
        <th scope="row">
          <button
            type="button"
            class="tel__cell-button"
            :aria-pressed="item.event.id === selectedId"
            @click="emit('select', item)"
          >{{ item.event.title }}</button>
        </th>
        <td>{{ laneName(item.event.laneId) }}</td>
        <td class="tel__mono">{{ item.event.start ? formatDate(item.event.start, item.event.precision) : '—' }}</td>
        <td class="tel__mono">{{ item.event.end ? formatDate(item.event.end, item.event.precision) : '—' }}</td>
        <td>{{ item.event.precision ? precisionNames[item.event.precision] : '—' }}</td>
        <td><TimelineOrigin v-if="originFor(item)" :origin="originFor(item)!" with-text /><template v-else>—</template></td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.tel__empty { margin: var(--space-4) 0; color: var(--ink-muted); font-size: 13px; }
.tel__list { display: grid; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
.tel__row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-1) var(--space-3); width: 100%; padding: var(--space-2) var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); color: var(--ink); text-align: left; font: inherit; }
.tel__row[aria-pressed="true"] { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.tel__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tel__meta { grid-column: 1; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; }
.tel__origin { grid-column: 2; grid-row: 1; color: var(--accent-text); font-size: 12px; }
.tel__table { width: 100%; border-collapse: collapse; font-size: 13px; }
.tel__table th, .tel__table td { padding: var(--space-2); border-bottom: 1px solid var(--border); text-align: left; vertical-align: middle; }
.tel__table thead th { color: var(--ink-muted); font-weight: 500; }
.tel__cell-button { padding: 0; border: 0; background: transparent; color: var(--ink); font: inherit; text-align: left; }
.tel__cell-button[aria-pressed="true"] { text-decoration: underline; }
.tel__mono { font-family: var(--font-mono); font-size: 11px; }
.nl-btn:focus-visible, .tel__row:focus-visible, .tel__cell-button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
</style>
