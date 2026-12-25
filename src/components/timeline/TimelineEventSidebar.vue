<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import type { EffectiveEvent, Lane } from '@/api/timeline'
import ViewBar, { type ViewBarOption } from '@/components/db/ViewBar.vue'
import TimelineOrigin from '@/components/timeline/TimelineOrigin.vue'
import { useLabel } from '@/i18n/label'
import { formatDate } from '@/timeline/date'
import {
  arrangeEvents,
  calendarsOf,
  DEFAULT_QUERY,
  NO_LANE,
  type ListGroup,
  type ListQuery,
  type ListSort,
  type ScheduleFilter,
  type SourceFilter,
} from '@/timeline/eventList'
import { originOf, type TimelineOrigin as Origin } from '@/timeline/origin'
import { GREGORIAN } from '@/timeline/rulesetMath'
import { useRulesetName } from '@/timeline/rulesetName'

/** `calendarNames` maps a ruleset id to its display name. Missing ids show the id, Gregorian its built-in name. */
const props = withDefaults(defineProps<{
  events: EffectiveEvent[]
  lanes: Lane[]
  projectScope: boolean
  selectedId: string | null
  calendarNames?: Record<string, string>
}>(), { calendarNames: () => ({}) })
const emit = defineEmits<{ select: [item: EffectiveEvent] }>()

const label = useLabel()
const nameOf = useRulesetName()
const query = reactive<ListQuery>({ ...DEFAULT_QUERY })
const buckets = computed(() => arrangeEvents(props.events, query, props.lanes, props.projectScope))
const count = computed(() => buckets.value.reduce((total, bucket) => total + bucket.items.length, 0))

const groupOptions = computed<ViewBarOption[]>(() => [
  { value: 'none', label: label('不分組', 'None') },
  { value: 'lane', label: label('依軌道', 'By lane') },
  { value: 'origin', label: label('依來源', 'By source') },
])
const sortOptions = computed<ViewBarOption[]>(() => [
  { value: 'date', label: label('開始時間', 'Start') },
  { value: 'title', label: label('標題', 'Title') },
  { value: 'lane', label: label('軌道', 'Lane') },
])
const calendarOptions = computed(() => [
  { value: 'all', name: label('全部曆法', 'All calendars') },
  ...calendarsOf(props.events, props.lanes).map((id) => ({ value: id, name: calendarName(id) })),
])
const laneOptions = computed(() => [
  { value: 'all', name: label('全部軌道', 'All lanes') },
  ...props.lanes
    .filter((lane) => query.calendar === 'all' || lane.rulesetId === query.calendar)
    .map((lane) => ({ value: lane.id, name: lane.name })),
  { value: NO_LANE, name: label('未分軌', 'No lane') },
])
const originNames = computed<Record<Origin | 'plain', string>>(() => ({
  overridden: label('覆寫', 'Overridden'),
  inherited: label('繼承', 'Inherited'),
  project: label('專案', 'Project'),
  plain: label('無來源', 'No source'),
}))
const sourceOptions = computed<{ value: SourceFilter; name: string }[]>(() => [
  { value: 'all', name: label('全部來源', 'All sources') },
  ...(['overridden', 'inherited', 'project', 'plain'] as const).map((value) => ({ value, name: originNames.value[value] })),
])
const scheduleOptions = computed<{ value: ScheduleFilter; name: string }[]>(() => [
  { value: 'all', name: label('全部', 'All') },
  { value: 'scheduled', name: label('已排程', 'Scheduled') },
  { value: 'unscheduled', name: label('未排程', 'Unscheduled') },
])

function calendarName(id: string): string {
  return id === GREGORIAN.id ? nameOf(GREGORIAN) : (props.calendarNames[id] ?? id)
}

watch(() => query.calendar, () => {
  if (!laneOptions.value.some((option) => option.value === query.lane)) query.lane = 'all'
})

function laneName(laneId: string | null): string {
  return props.lanes.find((lane) => lane.id === laneId)?.name ?? label('未分軌', 'No lane')
}

function groupName(key: string): string {
  if (query.group === 'lane') return laneName(key)
  return originNames.value[key as Origin | 'plain']
}

function dateText(item: EffectiveEvent): string {
  const { start, end, precision } = item.event
  if (!start) return label('未排程', 'Unscheduled')
  return end ? `${formatDate(start, precision)} – ${formatDate(end, precision)}` : formatDate(start, precision)
}

function originOfItem(item: EffectiveEvent): Origin | null {
  return originOf(item.source, props.projectScope)
}

function setGroup(value: string) {
  query.group = value as ListGroup
}

function setSort(value: string) {
  query.sort = value as ListSort
}
</script>

<template>
  <section class="tls" :aria-label="label('事件總表', 'Event list')">
    <h2 class="tls__title">{{ label('事件總表', 'Event list') }}</h2>
    <ViewBar
      compact
      :group-options="groupOptions"
      :group="query.group"
      :sort-options="sortOptions"
      :sort="query.sort"
      @update:group="setGroup"
      @update:sort="setSort"
    />
    <div class="tls__filters">
      <select v-model="query.calendar" class="nl-input" :aria-label="label('曆法', 'Calendar')">
        <option v-for="option in calendarOptions" :key="option.value" :value="option.value">{{ option.name }}</option>
      </select>
      <select v-model="query.lane" class="nl-input" :aria-label="label('篩選軌道', 'Filter by lane')">
        <option v-for="option in laneOptions" :key="option.value" :value="option.value">{{ option.name }}</option>
      </select>
      <select v-model="query.source" class="nl-input" :aria-label="label('篩選來源', 'Filter by source')">
        <option v-for="option in sourceOptions" :key="option.value" :value="option.value">{{ option.name }}</option>
      </select>
      <select v-model="query.schedule" class="nl-input" :aria-label="label('篩選排程', 'Filter by schedule')">
        <option v-for="option in scheduleOptions" :key="option.value" :value="option.value">{{ option.name }}</option>
      </select>
      <input
        v-model="query.text"
        type="search"
        class="nl-input"
        :placeholder="label('搜尋標題', 'Search titles')"
        :aria-label="label('搜尋標題', 'Search titles')"
      />
    </div>
    <div class="tls__body">
    <p class="tls__count">{{ label(`${count} 事件`, `${count} events`) }}</p>
    <div v-for="bucket in buckets" :key="bucket.key" class="tls__group">
      <h3 v-if="query.group !== 'none'" class="tls__group-title">
        {{ groupName(bucket.key) }}
        <span class="tls__count">{{ bucket.items.length }}</span>
      </h3>
      <ul class="tls__list">
        <li v-for="item in bucket.items" :key="item.event.id">
          <button
            type="button"
            class="tls__row"
            :aria-pressed="item.event.id === selectedId"
            @click="emit('select', item)"
          >
            <span class="tls__name">{{ item.event.title }}</span>
            <span class="tls__meta">{{ laneName(item.event.laneId) }} · {{ dateText(item) }}</span>
            <TimelineOrigin v-if="originOfItem(item)" :origin="originOfItem(item)!" />
          </button>
        </li>
      </ul>
    </div>
    <p v-if="!buckets.length" class="tls__empty">{{ label('沒有符合的事件', 'No matching events') }}</p>
    </div>
  </section>
</template>

<style scoped>
.tls { display: flex; flex-direction: column; gap: var(--space-3); height: 100%; min-height: 0; min-width: 0; padding: var(--space-3); }
.tls__body { position: relative; display: flex; flex: 1; flex-direction: column; gap: var(--space-3); min-height: 0; margin: calc(var(--space-1) * -1); padding: var(--space-1); overflow: auto; }
.tls__title { margin: 0; font-size: 14px; font-weight: 600; color: var(--ink); }
.tls__filters { display: flex; flex-direction: column; gap: var(--space-2); }
.tls__filters .nl-input { width: 100%; min-width: 0; box-sizing: border-box; }
.tls__count { margin: 0; font-size: 12px; color: var(--ink-muted); }
.tls__group-title { display: flex; align-items: center; gap: var(--space-2); margin: var(--space-2) 0 0; font-size: 12px; font-weight: 600; color: var(--ink-muted); }
.tls__list { display: flex; flex-direction: column; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
.tls__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 2px var(--space-2);
  width: 100%;
  padding: var(--space-2);
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.tls__row:hover { background: var(--surface-3); }
.tls__row[aria-pressed='true'] { background: var(--surface-3); outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.tls__row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.tls__name { min-width: 0; overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.tls__meta { grid-column: 1; min-width: 0; overflow: hidden; font-size: 12px; color: var(--ink-muted); text-overflow: ellipsis; white-space: nowrap; }
.tls__row > :last-child:not(.tls__meta) { grid-column: 2; grid-row: 1 / span 2; }
.tls__empty { margin: 0; font-size: 13px; color: var(--ink-muted); }
@media (prefers-reduced-motion: reduce) {
  .tls__row { transition: none; }
}
</style>
