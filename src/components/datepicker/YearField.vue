<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { jumpYear, parseYear } from './logic'
import UiButton from '@/ui/UiButton.vue'
import UiInput from '@/ui/UiInput.vue'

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

/** Grid order: plus row, then minus row, so each minus sits under its plus. */
const STEPS = [1, 10, 100, 1000, -1, -10, -100, -1000]
const off = computed(() => Boolean(props.disabled || props.locked))
/** Text being typed. Null when the field shows the value. */
const draft = ref<string | null>(null)
const shown = computed(() => draft.value ?? String(props.modelValue ?? 0))
const flagged = computed(() => Boolean(props.invalid) || (draft.value !== null && parseYear(draft.value) === null))

function stepLabel(delta: number) {
  const n = Math.abs(delta)
  const unit = n === 1 ? 'year' : 'years'
  return delta > 0
    ? label(`加 ${n} 年`, `Add ${n} ${unit}`)
    : label(`減 ${n} 年`, `Subtract ${n} ${unit}`)
}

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
  <div class="yf" role="group" :aria-labelledby="captionId" :class="{ 'is-off': off }">
    <span :id="captionId" class="yf__caption">{{ label('年份', 'Year') }}</span>
    <div class="yf__row">
      <UiInput
        :id="inputId ?? id"
        class="yf__num"
        data-ui-size="year"
        :class="{ 'is-dim': draft === null && modelValue === null }"
        type="text"
        inputmode="numeric"
        autocomplete="off"
        :aria-labelledby="captionId"
        :invalid="!!flagged"
        :model-value="shown"
        :disabled="off"
        @input="draft = ($event.target as HTMLInputElement).value"
        @keydown.enter="commit"
        @keydown.esc="draft = null"
        @blur="commit"
      />
      <div class="yf__steps">
        <UiButton
          v-for="n in STEPS"
          :key="n"
          variant="ghost"
          class="yf__step"
          data-ui-size="step"
          tabindex="-1"
          :aria-label="stepLabel(n)"
          :disabled="off"
          @click="jump(n)"
        >{{ n > 0 ? `+${n}` : n }}</UiButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.yf { display: grid; grid-template-columns: minmax(0, 1fr); justify-items: start; gap: var(--cat-space-1); min-width: 0; }
.yf__caption { font-size: 11px; line-height: 16px; color: var(--cat-sub); }
.yf__row { display: flex; align-items: center; gap: var(--cat-space-2); width: 100%; min-width: 0; }
.yf__steps { display: grid; flex: 1 0 auto; min-width: 0; max-width: calc(4 * 40px + 3 * var(--cat-space-1)); grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--cat-space-1); }
.yf__step { min-width: 0; padding: 0; font-family: var(--cat-font-mono); font-size: 11px; }
.yf__num { flex: 0 1 8ch; min-width: 0; height: var(--cat-control-h); padding: 0 var(--cat-space-2); font-family: var(--cat-font-mono); font-size: 22px; text-align: center; font-variant-numeric: tabular-nums; }
.yf__num.is-dim, .yf.is-off .yf__num { color: var(--cat-sub); }
.yf__num[aria-invalid='true'] { border-color: var(--cat-danger); }
</style>
