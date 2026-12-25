<script setup lang="ts">
import { computed, reactive, ref, useId } from 'vue'
import type { Ruleset } from '@/db/calendar'
import type { DateRangeValue } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { compareDates, finestPrecision } from '@/timeline/date'
import { dateDraft, dateRangeIssue, toDate, type DateDraft } from '@/timeline/draft'
import { daysIn } from '@/timeline/rulesetMath'
import MonthWheel from './MonthWheel.vue'
import Ruler from './Ruler.vue'
import YearField from './YearField.vue'
import { clampDay } from './logic'

type Side = 'start' | 'end'

const props = defineProps<{
  modelValue: DateRangeValue
  /** The event's calendar. Its months, day counts and hours bound the pickers. */
  ruleset: Ruleset
  /** Id of the start year input, so a visible label can point at it. */
  inputId?: string
  invalidStart?: boolean
  invalidEnd?: boolean
  disabled?: boolean
  locked?: boolean
  /** One picker for a single date: no tabs, no end, no hour ruler. */
  single?: boolean
  /** Element the active side's month wheel docks to. Unset draws both wheels in place. */
  dockTo?: HTMLElement | null
  /** Start above end, no tabs, the `between` slot between them. Each side docks its own wheel beside it. */
  stacked?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: DateRangeValue] }>()
const label = useLabel()
const toast = useToastStore()
const uid = useId()
const active = ref<Side>('start')
/** The side blocks, which their docked wheels centre on when stacked. */
const sideEls = reactive<Partial<Record<Side, HTMLElement>>>({})
const shownSides = computed(() => (props.single ? SIDES.slice(0, 1) : SIDES))

const start = computed(() => dateDraft(props.modelValue.start))
const end = computed(() => dateDraft(props.modelValue.end))
const endBeforeStart = computed(() => dateRangeIssue(start.value, end.value, null, props.ruleset)?.field === 'end')

function date(which: Side): DateDraft {
  return which === 'start' ? start.value : end.value
}

/** Zero-based month index, kept inside the ruleset. An empty month reads as the first. */
function monthIndex(month: number | null): number {
  return Math.min(Math.max((month ?? 1) - 1, 0), props.ruleset.months.length - 1)
}

function dayCount(parts: DateDraft): number {
  return daysIn(props.ruleset, monthIndex(parts.month), parts.year)
}

/** Parts after a pick on a finer one: the empty coarser parts take their shown minimum. */
function fillCoarser(parts: DateDraft): DateDraft {
  const day = parts.day ?? (parts.hour !== null ? 1 : null)
  const month = parts.month ?? (day !== null ? 1 : null)
  return { year: parts.year, month, day, hour: parts.hour }
}

function valueOf(startParts: DateDraft, endParts: DateDraft): DateRangeValue {
  const startDate = toDate(startParts)
  const value: DateRangeValue = {
    start: startDate,
    end: toDate(endParts),
    precision: startDate ? finestPrecision(startDate) : null,
  }
  if (props.modelValue.rulesetId !== undefined) value.rulesetId = props.modelValue.rulesetId
  return value
}

/** A side is inert while the start is unscheduled, and the end follows that rule. */
function sideOff(which: Side): boolean {
  return Boolean(props.disabled) || (which === 'end' && start.value.year === null)
}

/** The parts of a side are inert until its year is set. */
function partsOff(which: Side): boolean {
  return sideOff(which) || date(which).year === null
}

function flagged(which: Side): boolean {
  return which === 'start' ? Boolean(props.invalidStart) : Boolean(props.invalidEnd) || endBeforeStart.value
}

/** Arrow keys move to the other tab and focus it. */
function onTabKey(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const tab = event.currentTarget as HTMLElement
  const other = (tab.nextElementSibling ?? tab.previousElementSibling) as HTMLElement
  active.value = other.dataset.side as Side
  other.focus()
}

/** Applies one pick to a side. Clamps the day, moves the end when the start passes it, and says so when the end is before the start. */
function pick(which: Side, patch: Partial<DateDraft>) {
  const next = fillCoarser({ ...date(which), ...patch })
  if (next.day !== null) next.day = clampDay(next.day, dayCount(next))
  let nextStart = start.value
  let nextEnd = end.value
  if (which === 'start') {
    nextStart = next
    if (end.value.year !== null && compareDates(toDate(next)!, toDate(end.value)!) > 0) nextEnd = { ...next }
  } else {
    nextEnd = next
  }
  const issue = dateRangeIssue(nextStart, nextEnd, null, props.ruleset)
  if (issue?.field === 'end') toast.push(label(issue.zh, issue.en))
  emit('update:modelValue', valueOf(nextStart, nextEnd))
}

const SIDES: { which: Side; zh: string; en: string }[] = [
  { which: 'start', zh: '開始', en: 'Start' },
  { which: 'end', zh: '結束', en: 'End' },
]
</script>

<template>
  <div class="vdr" :class="{ 'is-off': disabled || locked, 'vdr--stacked': stacked }">
    <div v-if="!single && !stacked" class="vdr__tabs" role="tablist" :aria-label="label('開始 / 結束', 'Start / End')">
      <button
        v-for="side in SIDES"
        :id="`${uid}-${side.which}-tab`"
        :key="side.which"
        type="button"
        role="tab"
        class="vdr__tab"
        :data-side="side.which"
        :aria-selected="active === side.which"
        :aria-controls="`${uid}-${side.which}-panel`"
        :aria-invalid="side.which === 'end' && flagged('end') ? 'true' : undefined"
        @click="active = side.which"
        @keydown="onTabKey"
      >{{ label(side.zh, side.en) }}</button>
    </div>
    <template v-for="side in shownSides" :key="side.which">
    <div
      :id="`${uid}-${side.which}-panel`"
      :ref="(el) => { if (el) sideEls[side.which] = el as HTMLElement }"
      v-show="stacked || active === side.which"
      :role="single || stacked ? 'group' : 'tabpanel'"
      class="vdr__side"
      :class="{ 'is-invalid': side.which === 'end' && flagged('end') }"
      :aria-label="stacked ? label(side.zh, side.en) : undefined"
      :aria-labelledby="single || stacked ? undefined : `${uid}-${side.which}-tab`"
      @focusin="stacked && (active = side.which)"
      @pointerdown="stacked && (active = side.which)"
    >
      <p v-if="stacked" class="vdr__caption">{{ label(side.zh, side.en) }}</p>
      <YearField
        :model-value="date(side.which).year"
        :input-id="side.which === 'start' ? inputId : undefined"
        :invalid="flagged(side.which)"
        :disabled="sideOff(side.which)"
        :locked="locked"
        @update:model-value="pick(side.which, { year: $event })"
      />
      <div class="vdr__dials">
        <MonthWheel
          v-if="!dockTo || stacked || active === side.which"
          :months="ruleset.months"
          :model-value="date(side.which).month === null ? null : monthIndex(date(side.which).month)"
          :disabled="partsOff(side.which)"
          :locked="locked"
          :dock-to="dockTo"
          :dock-row="stacked ? sideEls[side.which] : null"
          :name="stacked && dockTo ? label(`${side.zh}月份`, `${side.en} month`) : undefined"
          @update:model-value="pick(side.which, { month: $event + 1 })"
        />
        <div class="vdr__rules">
          <Ruler
            :caption="label('日', 'Day')"
            :first="1"
            :count="dayCount(date(side.which))"
            :model-value="date(side.which).day"
            :disabled="partsOff(side.which)"
            :locked="locked"
            @update:model-value="pick(side.which, { day: $event })"
          />
          <Ruler
            v-if="!single"
            :caption="label('時', 'Hour')"
            :first="0"
            :count="ruleset.hoursPerDay"
            :model-value="date(side.which).hour"
            :disabled="partsOff(side.which)"
            :locked="locked"
            @update:model-value="pick(side.which, { hour: $event })"
          />
        </div>
      </div>
    </div>
    <slot v-if="stacked && side.which === 'start'" name="between" />
    </template>
  </div>
</template>

<style scoped>
.vdr { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-3); min-width: 0; }
.vdr__tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-1); min-width: 0; }
.vdr__tab { min-width: 0; padding: var(--space-1) var(--space-2); color: var(--ink-muted); background: var(--surface-1); border: 1px solid var(--border); border-radius: var(--radius-sm); cursor: pointer; }
.vdr__tab[aria-selected='true'] { color: var(--ink); border-color: var(--border-strong); }
.vdr__tab[aria-invalid='true'] { border-color: var(--danger); }
.vdr__side { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); align-content: start; min-width: 0; padding: var(--space-2); border: 1px solid transparent; border-radius: var(--radius-md); }
.vdr__side.is-invalid { border-color: var(--danger); }
.vdr__caption { margin: 0; color: var(--ink); font-size: 13px; font-weight: 600; line-height: 18px; }
/* Stacked: the start at the top, the end at the bottom, what sits between them in the middle. */
.vdr--stacked { display: flex; flex-direction: column; }
.vdr__dials { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); }
.vdr__rules { display: grid; flex: 1 1 200px; gap: var(--space-2); min-width: 0; }
</style>
