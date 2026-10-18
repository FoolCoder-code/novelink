<script setup lang="ts">
import { computed, useId } from 'vue'
import type { SlotKind } from '@/api/world'
import { SLOT_KIND_LABELS, type Options, type Value } from '@/db/slots'
import OriginBadge from '@/components/OriginBadge.vue'
import { FIELD_COMPONENTS } from './index'
import { useLabel } from '@/i18n/label'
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
  /** A project field on a group entry: shows the 專案 tag and never offers override. */
  project?: boolean
  /** A group field whose definition this project overrides: shows the 欄位已覆寫 tag. */
  slotOverridden?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: Value]
  override: []
  revert: []
}>()

const bilingual = useLabel()
const controlId = useId()
const inherited = computed(() => props.state === 'inherited')
const typeText = computed(() =>
  props.kind === 'RELATION' && props.relationTargetName
    ? `${SLOT_KIND_LABELS.RELATION} → ${props.relationTargetName}`
    : SLOT_KIND_LABELS[props.kind],
)
</script>

<template>
  <div class="nl-slot">
    <div class="nl-slot__head">
      <label class="nl-slot__label" :for="controlId">{{ label }}<span v-if="required" class="nl-slot__req" aria-hidden="true"> *</span></label>
      <OriginBadge v-if="project" origin="project" />
      <span v-if="slotOverridden" class="nl-tag">{{ bilingual('欄位已覆寫', 'Slot overridden') }}</span>
      <span class="nl-slot__type">{{ typeText }}</span>
    </div>
    <div v-if="state === 'inherited'" class="nl-slot__state">
      <OriginBadge origin="group" :text="groupName || undefined" />
      <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('override')">{{ bilingual('覆寫', 'Override') }}</button>
    </div>
    <div v-else-if="state === 'overridden'" class="nl-slot__state">
      <span class="nl-slot__mark">● {{ bilingual('已覆寫', 'Overridden') }}</span>
      <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('revert')">{{ bilingual('還原', 'Revert') }}</button>
    </div>
    <div class="nl-slot__field" :class="{ 'nl-slot__field--invalid': !!error }">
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
  </div>
</template>

<style scoped>
.nl-slot { min-width: 0; max-width: 100%; }
.nl-slot__req { color: var(--danger); }
.nl-slot__head { gap: var(--space-2); }
.nl-slot__head > .nl-tag { align-self: baseline; }
.nl-slot__state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.nl-slot__mark { font-size: 12px; line-height: 16px; color: var(--ink-muted); }
.nl-slot__field { min-width: 0; }
.nl-slot__field--invalid { border: 1px solid var(--danger); border-radius: var(--radius-md); }
/* Boxed controls (LIST, TABLE, RELATION) share the inherited look of the text-style inputs. */
.nl-slot__field :deep(.nl-slot__box[aria-disabled='true']) {
  background: var(--surface-0);
  color: var(--ink-disabled);
  box-shadow: none;
}
</style>
