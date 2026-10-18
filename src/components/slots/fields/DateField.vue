<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { isGregorianLeap, validateDatetime, type Ruleset, type Violation } from '@/db/calendar'
import { DEFAULT_RULESET_ID, dateRulesetId, type DateValue, type Value } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import type { FieldProps } from '../types'

type Part = 'year' | 'month' | 'day'
interface Parts {
  ok: boolean
  value: DateValue | null
  bad: Record<Part, boolean>
}

const props = defineProps<FieldProps>()
const bilingual = useLabel()
const calendar = useCalendarStore()
const toast = useToastStore()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()

const year = ref('')
const month = ref('')
const day = ref('')

/** Returns `undefined` for text that is not a positive integer, `null` for empty. */
function positiveInt(raw: string): number | null | undefined {
  if (raw === '') return null
  if (!/^\d+$/.test(raw)) return undefined
  const n = Number(raw)
  return n >= 1 ? n : undefined
}

function parts(y: string, m: string, d: string): Parts {
  const yt = y.trim()
  const mo = positiveInt(m.trim())
  const dy = positiveInt(d.trim())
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

const rulesetId = computed(() => dateRulesetId(props.options))
const missing = computed(() => calendar.rulesets.length > 0 && !calendar.rulesets.some((r) => r.id === rulesetId.value))
/** Falls back to Gregorian while the ruleset is missing. Undefined until the list has loaded. */
const ruleset = computed<Ruleset | undefined>(() =>
  calendar.rulesets.find((r) => r.id === (missing.value ? DEFAULT_RULESET_ID : rulesetId.value)),
)
const monthNames = computed(() => ruleset.value?.months ?? [])

/** Violations are tagged, never blocking. An unparsed field has nothing to check. */
const violations = computed<Violation[]>(() => {
  const value = result.value.value
  if (!ruleset.value || !value) return []
  return validateDatetime(ruleset.value, value)
})
const violatedParts = computed(() => new Set<string>(violations.value.map((v) => v.part)))
const violationDetail = computed(() =>
  violations.value
    .map((v) => {
      if (v.code === 'needs_month') return bilingual('需先填月', 'Month needed')
      return v.part === 'month' ? bilingual('月不在此曆法內', 'Month not in this calendar') : bilingual('日超出此月天數', 'Day beyond this month')
    })
    .join('、'),
)

/** Largest day for the chosen month and year, or undefined until both are known. */
const dayLimit = computed(() => {
  const value = result.value.value
  const rule = ruleset.value
  const entry = value?.month != null && rule ? rule.months[value.month - 1] : undefined
  if (!value || !rule || !entry) return undefined
  const leap = rule.leap === 'gregorian' && value.month === 2 && isGregorianLeap(value.year)
  return entry.days + (leap ? 1 : 0)
})

function partLabel(name: string): string {
  return props.ariaLabel ? `${props.ariaLabel} ${name}` : name
}

function flagged(part: Part): boolean {
  return props.invalid || result.value.bad[part] || violatedParts.value.has(part)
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

async function loadRulesets() {
  try {
    await calendar.load()
  } catch (error) {
    toast.pushError(error)
  }
}

load(props.modelValue)

onMounted(() => {
  if (calendar.rulesets.length === 0) void loadRulesets()
})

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
        :list="`${inputId}-months`"
        :placeholder="bilingual('月', 'M')"
        :aria-label="partLabel(bilingual('月', 'Month'))"
        :value="month"
        :readonly="disabled"
        :aria-disabled="disabled ? 'true' : undefined"
        :aria-invalid="flagged('month') ? 'true' : undefined"
        @input="setPart('month', $event)"
      />
      <datalist :id="`${inputId}-months`">
        <option v-for="(entry, index) in monthNames" :key="index" :value="index + 1">{{ entry.name }}</option>
      </datalist>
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
        :aria-description="dayLimit ? bilingual(`最多 ${dayLimit} 日`, `Up to ${dayLimit} days`) : undefined"
        @input="setPart('day', $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.nl-date-field { display: grid; gap: 6px; min-width: 0; }
.nl-date__tags { display: flex; flex-wrap: wrap; gap: 6px; }
.nl-date__tag { height: 22px; }
.nl-date__tag--off { color: var(--danger); border-color: var(--danger); }
.nl-date__tag--missing { color: var(--accent-text); border-color: var(--accent); }
.nl-date__tag:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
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
