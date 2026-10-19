<script setup lang="ts">
import { computed, onMounted } from 'vue'
import VisualDateRange from '@/components/datepicker/VisualDateRange.vue'
import { validateDatetime, type Ruleset, type Violation } from '@/db/calendar'
import { DEFAULT_RULESET_ID, dateRulesetId, type DateRangeValue, type DateValue, type Value } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import type { FieldProps } from '../types'
import DateCollapse from './DateCollapse.vue'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()
const bilingual = useLabel()
const calendar = useCalendarStore()
const toast = useToastStore()

const rulesetId = computed(() => dateRulesetId(props.options))
const missing = computed(() => calendar.rulesets.length > 0 && !calendar.rulesets.some((r) => r.id === rulesetId.value))
/** Falls back to Gregorian while the ruleset is missing. Undefined until the list has loaded. */
const ruleset = computed<Ruleset | undefined>(() =>
  calendar.rulesets.find((r) => r.id === (missing.value ? DEFAULT_RULESET_ID : rulesetId.value)),
)
const name = computed(() => props.fieldName ?? props.ariaLabel ?? '')

function asDate(value: Value): DateValue | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && 'year' in value
    ? (value as DateValue)
    : null
}
const stored = computed(() => asDate(props.modelValue))

/** The picker works on a range. A single date is its start, with no hour. */
const range = computed<DateRangeValue>(() => ({
  start: stored.value ? { ...stored.value, hour: null } : null,
  end: null,
  precision: null,
}))

/** Violations are tagged, never blocking. A value the picker made is always on its calendar. */
const violations = computed<Violation[]>(() => {
  const value = stored.value
  if (!ruleset.value || !value) return []
  return validateDatetime(ruleset.value, value)
})
const violationDetail = computed(() =>
  violations.value
    .map((v) => {
      if (v.code === 'needs_month') return bilingual('需先填月', 'Month needed')
      return v.part === 'month' ? bilingual('月不在此曆法內', 'Month not in this calendar') : bilingual('日超出此月天數', 'Day beyond this month')
    })
    .join('、'),
)

const summary = computed(() => {
  const value = stored.value
  if (!value) return bilingual('未設定', 'Not set')
  const parts = [`Y${value.year}`]
  if (value.month !== null) parts.push(ruleset.value?.months[value.month - 1]?.name ?? String(value.month))
  if (value.day !== null) parts.push(bilingual(`${value.day}日`, `Day ${value.day}`))
  return parts.join(' · ')
})

function onPick(value: DateRangeValue) {
  const start = value.start
  emit('update:modelValue', start ? { year: start.year, month: start.month, day: start.day } : null)
}

async function loadRulesets() {
  try {
    await calendar.load()
  } catch (error) {
    toast.pushError(error)
  }
}

onMounted(() => {
  if (calendar.rulesets.length === 0) void loadRulesets()
})
</script>

<template>
  <div class="nl-date-field">
    <div v-if="missing || violations.length" class="nl-date__tags">
      <span v-if="missing" class="nl-tag nl-date__tag nl-date__tag--missing" tabindex="0">
        {{ bilingual('曆法遺失', 'Calendar missing') }}
      </span>
      <span
        v-else
        class="nl-tag nl-date__tag nl-date__tag--off"
        tabindex="0"
        :title="violationDetail"
        :aria-description="violationDetail"
      >
        {{ bilingual('不合曆法', 'Off calendar') }}
      </span>
    </div>
    <DateCollapse v-if="ruleset" :name="name" :summary="summary" :required="required">
      <VisualDateRange
        single
        :model-value="range"
        :ruleset="ruleset"
        :input-id="inputId"
        :disabled="disabled"
        :invalid-start="invalid || violations.length > 0"
        @update:model-value="onPick"
      />
    </DateCollapse>
  </div>
</template>

<style scoped>
.nl-date-field { display: grid; gap: 6px; min-width: 0; }
.nl-date__tags { display: flex; flex-wrap: wrap; gap: 6px; }
.nl-date__tag { height: 22px; }
.nl-date__tag--off { color: var(--danger); border-color: var(--danger); }
.nl-date__tag--missing { color: var(--accent-text); border-color: var(--accent); }
.nl-date__tag:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
</style>
