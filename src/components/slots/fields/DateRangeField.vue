<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { EventDate, Precision } from '@/api/timeline'
import DateDraftInput from '@/components/DateDraftInput.vue'
import { PRECISION_CHOICES } from '@/components/dateChoices'
import { validateDatetime, type Violation } from '@/db/calendar'
import { DEFAULT_RULESET_ID, type DateRangeValue } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { finestPrecision } from '@/timeline/date'
import { draftIssue, emptyDraft, type DateDraft } from '@/timeline/draft'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import type { FieldProps } from '../types'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: DateRangeValue] }>()
const bilingual = useLabel()
const calendar = useCalendarStore()
const toast = useToastStore()

const stored = computed(() => props.modelValue as DateRangeValue | null)
const start = ref<DateDraft>(blank())
const end = ref<DateDraft>(blank())
const precision = ref<Precision | null>(null)

function blank(): DateDraft {
  return { year: null, month: null, day: null, hour: null }
}

function toDraft(date: EventDate | null): DateDraft {
  return date ? { ...date } : blank()
}

function toEventDate(date: DateDraft): EventDate | null {
  if (date.year === null) return null
  return { year: date.year, month: date.month, day: date.day, hour: date.hour }
}

function load(value: DateRangeValue | null) {
  start.value = toDraft(value?.start ?? null)
  end.value = toDraft(value?.end ?? null)
  precision.value = value?.precision ?? null
}

/** The first problem in the typed range, in form order, from the timeline rules. */
const issue = computed(() =>
  draftIssue({ ...emptyDraft(), title: 'range', start: start.value, end: end.value, precision: precision.value }),
)

const ruleset = computed(() => {
  const id = stored.value?.rulesetId ?? DEFAULT_RULESET_ID
  return calendar.rulesets.find((r) => r.id === id) ?? calendar.rulesets.find((r) => r.id === DEFAULT_RULESET_ID)
})

/** Month length and hours come from the ruleset. Missing rulesets check nothing here. */
function calendarViolations(date: DateDraft): Violation[] {
  if (!ruleset.value || date.year === null) return []
  return validateDatetime(ruleset.value, date)
}

const startViolations = computed(() => calendarViolations(start.value))
const endViolations = computed(() => calendarViolations(end.value))
const startInvalid = computed(() => props.invalid || issue.value?.field === 'start' || startViolations.value.length > 0)
const endInvalid = computed(() => props.invalid || issue.value?.field === 'end' || endViolations.value.length > 0)
const precisionInvalid = computed(() => props.invalid || issue.value?.field === 'precision')

function violationText(violation: Violation): string {
  if (violation.code === 'needs_month') return bilingual('需先填月', 'Month needed')
  if (violation.part === 'month') return bilingual('月不在此曆法內', 'Month not in this calendar')
  if (violation.part === 'hour') return bilingual('時超出此曆法的每日時數', 'Hour beyond this calendar day')
  return bilingual('日超出此月天數', 'Day beyond this month')
}

/** One status message for the first problem. Empty when the range is valid. */
const message = computed(() => {
  if (issue.value) return bilingual(issue.value.zh, issue.value.en)
  const violation = [...startViolations.value, ...endViolations.value][0]
  return violation ? violationText(violation) : ''
})

watch(message, (text) => {
  if (text) toast.push(text)
})

/** The stored shape of the range, or undefined while it has a problem. */
function serialize(): DateRangeValue | undefined {
  if (issue.value || startViolations.value.length > 0 || endViolations.value.length > 0) return undefined
  const startDate = toEventDate(start.value)
  const value: DateRangeValue = {
    start: startDate,
    end: startDate ? toEventDate(end.value) : null,
    precision: startDate ? (precision.value ?? finestPrecision(startDate)) : null,
  }
  if (stored.value?.rulesetId !== undefined) value.rulesetId = stored.value.rulesetId
  return value
}

function commit() {
  const next = serialize()
  if (next) emit('update:modelValue', next)
}

function setStart(value: DateDraft) {
  start.value = value
  commit()
}

function setEnd(value: DateDraft) {
  end.value = value
  commit()
}

function setPrecision(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  precision.value = value === '' ? null : (value as Precision)
  commit()
}

// Loads an outside change (revert, override, another view). Keeps what the user is typing when it is the same range.
watch(stored, (next) => {
  if (JSON.stringify(serialize()) !== JSON.stringify(next)) load(next)
})

onMounted(() => {
  if (calendar.rulesets.length === 0) void loadRulesets()
})

async function loadRulesets() {
  try {
    await calendar.load()
  } catch (error) {
    toast.pushError(error)
  }
}

load(stored.value)
</script>

<template>
  <div class="nl-date-range">
    <DateDraftInput
      :model-value="start"
      :name="bilingual('開始', 'Start')"
      :input-id="inputId"
      :disabled="disabled"
      :invalid="startInvalid"
      @update:model-value="setStart"
    />
    <DateDraftInput
      :model-value="end"
      :name="bilingual('結束', 'End')"
      :disabled="disabled"
      :invalid="endInvalid"
      @update:model-value="setEnd"
    />
    <label class="nl-date-range__precision">
      <span class="nl-label">{{ bilingual('精度', 'Precision') }}</span>
      <select
        class="nl-input"
        :value="precision ?? ''"
        :disabled="disabled"
        :aria-invalid="precisionInvalid ? 'true' : undefined"
        @change="setPrecision"
      >
        <option value="">{{ bilingual('依已填欄位', 'From filled fields') }}</option>
        <option v-for="choice in PRECISION_CHOICES" :key="choice.value" :value="choice.value">
          {{ bilingual(choice.zh, choice.en) }}
        </option>
      </select>
    </label>
  </div>
</template>

<style scoped>
.nl-date-range { display: grid; gap: var(--space-3); min-width: 0; }
@media (min-width: 480px) {
  .nl-date-range { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .nl-date-range__precision { grid-column: 1 / -1; }
}
.nl-date-range__precision { display: grid; gap: var(--space-1); }
.nl-date-range select[aria-invalid='true'] { border-color: var(--danger); }
</style>
