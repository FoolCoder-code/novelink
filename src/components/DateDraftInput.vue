<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import type { DateDraft } from '@/timeline/draft'

interface DatePart {
  key: keyof DateDraft
  zh: string
  en: string
  min: number
  max: number
  /** The value a step lands on when the part is still empty. */
  fallback: number
}

const props = defineProps<{
  modelValue: DateDraft
  /** Accessible name of the side, for example `開始 Start`. Each part reads as `name` + part name. */
  name: string
  /** Id of the year input, so a visible label can point at it. */
  inputId?: string
  disabled?: boolean
  invalid?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: DateDraft] }>()
const label = useLabel()

const parts: DatePart[] = [
  { key: 'year', zh: '年', en: 'Year', min: -99999, max: 99999, fallback: 0 },
  { key: 'month', zh: '月', en: 'Month', min: 1, max: 12, fallback: 1 },
  { key: 'day', zh: '日', en: 'Day', min: 1, max: 31, fallback: 1 },
  { key: 'hour', zh: '時', en: 'Hour', min: 0, max: 23, fallback: 0 },
]

function withPart(key: keyof DateDraft, value: number | null) {
  emit('update:modelValue', { ...props.modelValue, [key]: value })
}

function setNumber(part: DatePart, event: Event) {
  const raw = (event.target as HTMLInputElement).value
  withPart(part.key, raw === '' ? null : Number(raw))
}

/** Steps one part and clamps it to its bounds. An empty part jumps to its fallback. */
function step(part: DatePart, delta: number) {
  const current = props.modelValue[part.key]
  withPart(part.key, current === null ? part.fallback : Math.min(part.max, Math.max(part.min, current + delta)))
}
</script>

<template>
  <div class="tef__side">
    <span class="nl-label">{{ name }}</span>
    <div v-for="part in parts" :key="part.key" class="tef__part">
      <span class="tef__part-name">{{ label(part.zh, part.en) }}</span>
      <button
        type="button"
        class="nl-btn nl-btn--xs nl-btn--ghost tef__step"
        tabindex="-1"
        :aria-label="`${label('減少', 'Decrease')} ${name} ${label(part.zh, part.en)}`"
        :disabled="disabled"
        @click="step(part, -1)"
      >−</button>
      <input
        :id="part.key === 'year' ? inputId : undefined"
        class="nl-input tef__num"
        type="number"
        inputmode="numeric"
        :min="part.min"
        :max="part.max"
        :aria-label="`${name} ${label(part.zh, part.en)}`"
        :value="modelValue[part.key] ?? ''"
        :disabled="disabled"
        :aria-invalid="invalid"
        @input="setNumber(part, $event)"
        @keydown.up.prevent="step(part, 1)"
        @keydown.down.prevent="step(part, -1)"
      />
      <button
        type="button"
        class="nl-btn nl-btn--xs nl-btn--ghost tef__step"
        tabindex="-1"
        :aria-label="`${label('增加', 'Increase')} ${name} ${label(part.zh, part.en)}`"
        :disabled="disabled"
        @click="step(part, 1)"
      >+</button>
    </div>
  </div>
</template>

<style scoped>
.tef__side { display: grid; gap: var(--space-1); align-content: start; min-width: 0; }
.tef__part { display: grid; grid-template-columns: auto 24px minmax(0, 1fr) 24px; align-items: center; gap: 4px; }
.tef__part-name { min-width: 2.5em; color: var(--ink-muted); font-size: 12px; }
.tef__step { width: 24px; min-width: 24px; padding: 0; }
.tef__num { width: 100%; min-width: 0; padding: 0 4px; text-align: center; font-family: var(--font-mono); font-size: 11px; appearance: textfield; -moz-appearance: textfield; }
.tef__num::-webkit-inner-spin-button, .tef__num::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.tef__num[aria-invalid='true'] { border-color: var(--danger); }
</style>
