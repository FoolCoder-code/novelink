<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { jumpYear, parseYear } from './logic'

const props = defineProps<{
  /** Null shows 0, dimmed. */
  modelValue: number | null
  /** Id of the year input, so a visible label can point at it. */
  inputId?: string
  invalid?: boolean
  disabled?: boolean
  locked?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [value: number] }>()
const label = useLabel()
const toast = useToastStore()
const id = useId()
const captionId = `${id}-caption`

const BACK = [-1000, -100, -10, -1]
const FORWARD = [1, 10, 100, 1000]
const off = computed(() => Boolean(props.disabled || props.locked))
/** Text being typed. Null when the field shows the value. */
const draft = ref<string | null>(null)
const shown = computed(() => draft.value ?? String(props.modelValue ?? 0))
const flagged = computed(() => Boolean(props.invalid) || (draft.value !== null && parseYear(draft.value) === null))

function jump(delta: number) {
  if (off.value) return
  emit('update:modelValue', jumpYear(props.modelValue ?? 0, delta))
}

function commit() {
  if (draft.value === null) return
  const year = parseYear(draft.value)
  draft.value = null
  if (year === null) {
    toast.push(label('年份須為整數，例如 417 或 -5', 'Year must be a whole number, for example 417 or -5'))
    return
  }
  if (year !== props.modelValue) emit('update:modelValue', year)
}
</script>

<template>
  <div class="yf" :class="{ 'is-off': off }">
    <span :id="captionId" class="yf__caption">{{ label('年份', 'Year') }}</span>
    <div class="yf__row">
      <button
        v-for="n in BACK"
        :key="n"
        type="button"
        class="nl-btn nl-btn--xs nl-btn--ghost yf__step"
        tabindex="-1"
        :aria-label="`${label('年份', 'Year')} ${n}`"
        :disabled="off"
        @click="jump(n)"
      >{{ n }}</button>
      <input
        :id="inputId ?? id"
        class="nl-input yf__num"
        :class="{ 'is-dim': draft === null && modelValue === null }"
        type="text"
        inputmode="numeric"
        autocomplete="off"
        :aria-labelledby="captionId"
        :aria-invalid="flagged"
        :value="shown"
        :disabled="off"
        @input="draft = ($event.target as HTMLInputElement).value"
        @keydown.enter="commit"
        @keydown.esc="draft = null"
        @blur="commit"
      />
      <button
        v-for="n in FORWARD"
        :key="n"
        type="button"
        class="nl-btn nl-btn--xs nl-btn--ghost yf__step"
        tabindex="-1"
        :aria-label="`${label('年份', 'Year')} +${n}`"
        :disabled="off"
        @click="jump(n)"
      >+{{ n }}</button>
    </div>
  </div>
</template>

<style scoped>
.yf { display: grid; justify-items: center; gap: var(--space-1); min-width: 0; }
.yf__caption { font-size: 11px; line-height: 16px; color: var(--ink-muted); }
.yf__row { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: var(--space-1); }
.yf__step { min-width: 0; padding: 0 var(--space-2); font-family: var(--font-mono); font-size: 11px; }
.yf__num { width: 8ch; height: var(--control-lg); padding: 0 var(--space-2); font-family: var(--font-mono); font-size: 22px; text-align: center; font-variant-numeric: tabular-nums; }
.yf__num.is-dim, .yf.is-off .yf__num { color: var(--ink-disabled); }
.yf__num[aria-invalid='true'] { border-color: var(--danger); }
</style>
