<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useLabel } from '@/i18n/label'
import type { DateValue, Value } from '@/db/slots'
import type { FieldProps } from '../types'

type Part = 'year' | 'month' | 'day'
interface Parts {
  ok: boolean
  value: DateValue | null
  bad: Record<Part, boolean>
}

const props = defineProps<FieldProps>()
const bilingual = useLabel()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()

const year = ref('')
const month = ref('')
const day = ref('')

/** Returns `undefined` for text that is not a number in range, `null` for empty. */
function intIn(raw: string, min: number, max: number): number | null | undefined {
  if (raw === '') return null
  if (!/^\d+$/.test(raw)) return undefined
  const n = Number(raw)
  return n >= min && n <= max ? n : undefined
}

function parts(y: string, m: string, d: string): Parts {
  const yt = y.trim()
  const mo = intIn(m.trim(), 1, 12)
  const dy = intIn(d.trim(), 1, 31)
  const yr = /^-?\d+$/.test(yt) ? Number(yt) : null
  const bad: Record<Part, boolean> = {
    year: yt !== '' ? yr === null : mo !== null || dy !== null,
    month: mo === undefined,
    day: dy === undefined || (dy !== null && mo === null),
  }
  const ok = !bad.year && !bad.month && !bad.day
  if (!ok || yr === null) return { ok, value: null, bad }
  return { ok, value: { year: yr, month: mo ?? null, day: dy ?? null }, bad }
}

const result = computed(() => parts(year.value, month.value, day.value))

function partLabel(name: string): string {
  return props.ariaLabel ? `${props.ariaLabel} ${name}` : name
}

function flagged(part: Part): boolean {
  return props.invalid || result.value.bad[part]
}

function setPart(part: Part, event: Event) {
  const value = (event.target as HTMLInputElement).value
  if (part === 'year') year.value = value
  else if (part === 'month') month.value = value
  else day.value = value
  if (result.value.ok) emit('update:modelValue', result.value.value)
}

function asDate(value: Value): DateValue | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && 'year' in value
    ? (value as DateValue)
    : null
}

function load(value: Value) {
  const d = asDate(value)
  year.value = d ? String(d.year) : ''
  month.value = d?.month != null ? String(d.month) : ''
  day.value = d?.day != null ? String(d.day) : ''
}

load(props.modelValue)

watch(
  () => props.modelValue,
  (next) => {
    const r = result.value
    const d = asDate(next)
    const same = r.ok && (r.value === null
      ? d === null
      : d !== null && r.value.year === d.year && r.value.month === d.month && r.value.day === d.day)
    if (!same) load(next)
  },
)
</script>

<template>
  <div class="nl-date">
    <input
      :id="inputId"
      type="text"
      inputmode="numeric"
      class="nl-input nl-date__part nl-date__year"
      :placeholder="bilingual('年', 'Y')"
      :aria-label="partLabel(bilingual('年', 'Year'))"
      :value="year"
      :readonly="disabled"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-invalid="flagged('year') ? 'true' : undefined"
      @input="setPart('year', $event)"
    />
    <input
      :id="`${inputId}-month`"
      type="text"
      inputmode="numeric"
      class="nl-input nl-date__part"
      :placeholder="bilingual('月', 'M')"
      :aria-label="partLabel(bilingual('月', 'Month'))"
      :value="month"
      :readonly="disabled"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-invalid="flagged('month') ? 'true' : undefined"
      @input="setPart('month', $event)"
    />
    <input
      :id="`${inputId}-day`"
      type="text"
      inputmode="numeric"
      class="nl-input nl-date__part"
      :placeholder="bilingual('日', 'D')"
      :aria-label="partLabel(bilingual('日', 'Day'))"
      :value="day"
      :readonly="disabled"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-invalid="flagged('day') ? 'true' : undefined"
      @input="setPart('day', $event)"
    />
  </div>
</template>

<style scoped>
.nl-date { display: flex; gap: 6px; min-width: 0; }
.nl-date__part {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.nl-date__year { flex: 2; }
.nl-input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.nl-input[aria-invalid='true'] { border-color: var(--danger); }
.nl-input[readonly] { background: var(--surface-0); color: var(--ink-disabled); box-shadow: none; }
</style>
