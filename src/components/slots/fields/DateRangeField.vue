<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import VisualDateRange from '@/components/datepicker/VisualDateRange.vue'
import { DEFAULT_RULESET_ID, type DateRangeValue } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import { dateRangeIssue } from '@/timeline/draft'
import type { FieldProps } from '../types'
import DateCollapse from './DateCollapse.vue'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: DateRangeValue] }>()
const bilingual = useLabel()
const calendar = useCalendarStore()
const toast = useToastStore()

const EMPTY: DateRangeValue = { start: null, end: null, precision: null }
const NO_DATE = { year: null, month: null, day: null, hour: null }

const stored = computed(() => (props.modelValue as DateRangeValue | null) ?? EMPTY)
const name = computed(() => props.fieldName ?? props.ariaLabel ?? '')
/** Years only, for example `Y3–Y8`. */
const summary = computed(() => {
  const years = [stored.value.start, stored.value.end].flatMap((d) => (d ? [`Y${d.year}`] : []))
  return years.length ? years.join('–') : bilingual('未設定', 'Not set')
})

/** The range on screen. It keeps an end typed before the start, which is not stored. */
const shown = ref<DateRangeValue>({ ...stored.value })

const ruleset = computed(() => {
  const id = stored.value.rulesetId ?? DEFAULT_RULESET_ID
  return calendar.rulesets.find((r) => r.id === id) ?? calendar.rulesets.find((r) => r.id === DEFAULT_RULESET_ID)
})

/** Stores a range only when its end is not before its start. The picker shows the problem. */
function onChange(value: DateRangeValue) {
  shown.value = value
  if (dateRangeIssue(value.start ?? NO_DATE, value.end ?? NO_DATE, value.precision, ruleset.value)) return
  emit('update:modelValue', value)
}

// Loads an outside change (revert, override, another view). Keeps what the user is typing when it is the same range.
watch(stored, (next) => {
  if (JSON.stringify(shown.value) !== JSON.stringify(next)) shown.value = { ...next }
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
</script>

<template>
  <DateCollapse v-if="ruleset" :name="name" :summary="summary" :required="required">
    <VisualDateRange
      :model-value="shown"
      :ruleset="ruleset"
      :input-id="inputId"
      :disabled="disabled"
      :locked="locked"
      :invalid-start="invalid"
      :invalid-end="invalid"
      @update:model-value="onChange"
    />
  </DateCollapse>
</template>
