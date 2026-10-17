<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { NumberOptions, Value } from '@/db/slots'
import type { FieldProps } from '../types'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()

const text = ref(format(props.modelValue))
const opts = computed(() => props.options as NumberOptions)

/** `undefined` means the text does not parse. `null` means empty. */
function parse(raw: string): number | null | undefined {
  const s = raw.trim()
  if (s === '') return null
  const pattern = opts.value.integer ? /^[+-]?\d+$/ : /^[+-]?(\d+\.?\d*|\.\d+)$/
  if (!pattern.test(s)) return undefined
  const n = Number(s)
  return Number.isFinite(n) ? n : undefined
}

function format(value: Value): string {
  return typeof value === 'number' ? String(value) : ''
}

const parsed = computed(() => parse(text.value))

const outOfRange = computed(() => {
  const n = parsed.value
  if (typeof n !== 'number') return false
  const { min, max } = opts.value
  return (min !== null && n < min) || (max !== null && n > max)
})

const flagged = computed(() => props.invalid || parsed.value === undefined || outOfRange.value)

function onInput(event: Event) {
  text.value = (event.target as HTMLInputElement).value
  const n = parse(text.value)
  if (n !== undefined) emit('update:modelValue', n)
}

watch(
  () => props.modelValue,
  (next) => {
    const want = typeof next === 'number' ? next : null
    if (parse(text.value) === want) return
    text.value = format(next)
  },
)
</script>

<template>
  <div class="nl-num">
    <input
      :id="inputId"
      :aria-label="ariaLabel"
      type="text"
      class="nl-input nl-num__input"
      :inputmode="opts.integer ? 'numeric' : 'decimal'"
      :value="text"
      :readonly="disabled"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-invalid="flagged ? 'true' : undefined"
      @input="onInput"
    />
    <span v-if="opts.unit" class="nl-num__unit">{{ opts.unit }}</span>
  </div>
</template>

<style scoped>
.nl-num { display: flex; align-items: center; gap: 6px; min-width: 0; width: 100%; }
.nl-num__input {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.nl-num__unit {
  flex: none;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-muted);
}
.nl-input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.nl-input[aria-invalid='true'] { border-color: var(--danger); }
.nl-input[readonly] { background: var(--surface-0); color: var(--ink-disabled); box-shadow: none; }
</style>
