<script setup lang="ts">
import { computed, ref, useId, watchEffect } from 'vue'
import type { SlotKind } from '@/api/world'
import { SLOT_KIND_LABELS, type Options, type Value } from '@/db/slots'
import { FIELD_COMPONENTS } from './index'
import type { FieldState, RelationLookup } from './types'

const props = defineProps<{
  label: string
  kind: SlotKind
  options: Options
  modelValue: Value
  state?: FieldState
  groupName?: string
  lookup?: RelationLookup
  error?: string | null
  relationTargetName?: string
  required?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: Value]
  override: []
  revert: []
}>()

const controlId = useId()
const errorId = `${controlId}-error`
const field = ref<HTMLElement | null>(null)
const inherited = computed(() => props.state === 'inherited')
const typeText = computed(() =>
  props.kind === 'RELATION' && props.relationTargetName
    ? `${SLOT_KIND_LABELS.RELATION} → ${props.relationTargetName}`
    : SLOT_KIND_LABELS[props.kind],
)

// The field contract has no describedby prop, so the shell sets it on the control.
watchEffect(
  () => {
    const control = field.value?.querySelector(`[id="${controlId}"]`)
    if (!control) return
    if (props.error) control.setAttribute('aria-describedby', errorId)
    else control.removeAttribute('aria-describedby')
  },
  { flush: 'post' },
)
</script>

<template>
  <div class="nl-slot">
    <div class="nl-slot__head">
      <label class="nl-slot__label" :for="controlId">{{ label }}<span v-if="required" class="nl-slot__req" aria-hidden="true"> *</span></label>
      <span class="nl-slot__type">{{ typeText }}</span>
    </div>
    <div v-if="state === 'inherited'" class="nl-slot__state">
      <span class="nl-slot__mark">↓ {{ groupName || '群組' }}</span>
      <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('override')">覆寫 Override</button>
    </div>
    <div v-else-if="state === 'overridden'" class="nl-slot__state">
      <span class="nl-slot__mark">● 已覆寫</span>
      <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('revert')">還原 Revert</button>
    </div>
    <div ref="field" class="nl-slot__field">
      <component
        :is="FIELD_COMPONENTS[kind]"
        :model-value="modelValue"
        :options="options"
        :input-id="controlId"
        :disabled="inherited"
        :invalid="!!error"
        :lookup="lookup"
        @update:model-value="emit('update:modelValue', $event)"
      />
    </div>
    <p v-if="error" :id="errorId" class="nl-help nl-help--error" role="alert">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5l6 10.5H2z" /><path d="M8 6.5v3M8 11.5v.01" /></svg>
      <span>錯誤：{{ error }}</span>
    </p>
  </div>
</template>

<style scoped>
.nl-slot__req { color: var(--danger); }
.nl-slot__state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.nl-slot__mark { font-size: 12px; line-height: 16px; color: var(--ink-muted); }
.nl-slot__field { min-width: 0; }
.nl-help--error svg {
  flex: none;
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
