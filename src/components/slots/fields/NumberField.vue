<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { NumberOptions, Value } from '@/db/slots'
import type { FieldProps } from '../types'
import UiInput from '@/ui/UiInput.vue'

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
    <UiInput
      :id="inputId"
      :aria-label="ariaLabel"
      type="text"
      class="nl-num__input"
      :inputmode="opts.integer ? 'numeric' : 'decimal'"
      :model-value="text"
      :readonly="disabled"
      :aria-disabled="disabled ? 'true' : undefined"
      :invalid="flagged"
      @input="onInput"
    />
    <span v-if="opts.unit" class="nl-num__unit">{{ opts.unit }}</span>
  </div>
</template>

<style scoped>
.nl-num { display: flex; align-items: center; gap: var(--cat-space-2); min-width: 0; width: 100%; }
.nl-num__input { flex: 1; min-width: 0; font-family: var(--cat-font-mono); font-variant-numeric: tabular-nums; }
.nl-num__unit { flex: none; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }
</style>
