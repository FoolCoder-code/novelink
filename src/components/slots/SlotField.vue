<script setup lang="ts">
import { computed, useId } from 'vue'
import type { SlotKind } from '@/api/world'
import { SLOT_KIND_LABELS, type Options, type Value } from '@/db/slots'
import OriginBadge, { type Origin } from '@/components/OriginBadge.vue'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useSessionStore } from '@/stores/session'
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
  /** The event time field: shows the 時間軸 tag whatever its owner. A group event's time changes on the timeline only. */
  timeline?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: Value]
  override: []
  revert: []
}>()

const bilingual = useLabel()
const controlId = useId()
const session = useSessionStore()
const { tidy } = useInterfaceLevel()
const inherited = computed(() => props.state === 'inherited')
// Date fields draw their own name and required mark in the collapse toggle.
const dated = computed(() => props.kind === 'DATE' || props.kind === 'DATE_RANGE')
// Group or project follows the open view; an overridden field is always its own origin.
const origin = computed<Origin>(() => {
  if (props.timeline) return 'timeline'
  if (props.state === 'overridden' || props.slotOverridden) return 'overridden'
  if (props.state === 'inherited') return 'group'
  if (props.project) return 'project'
  return session.scope === 'group' ? 'group' : 'project'
})
const current = computed(() => origin.value === session.scope)
const originText = computed(() => {
  if (origin.value === 'overridden' && props.slotOverridden) return bilingual('欄位已覆寫', 'Slot overridden')
  if (origin.value === 'group' && inherited.value) return props.groupName || undefined
  return undefined
})
const typeText = computed(() =>
  props.kind === 'RELATION' && props.relationTargetName
    ? `${SLOT_KIND_LABELS.RELATION} → ${props.relationTargetName}`
    : SLOT_KIND_LABELS[props.kind],
)
</script>

<template>
  <div class="nl-slot">
    <div class="nl-slot__head">
      <label v-if="!dated" class="nl-slot__label" data-tip-clipped :for="controlId">{{ label }}<span v-if="required" class="nl-slot__req" aria-hidden="true"> *</span></label>
      <div class="nl-slot__state">
        <OriginBadge :origin="origin" :current="current" :text="originText" />
        <button v-if="inherited" type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('override')">{{ bilingual('覆寫', 'Override') }}</button>
        <button v-else-if="state === 'overridden'" type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('revert')">{{ bilingual('還原', 'Revert') }}</button>
      </div>
      <span v-if="!tidy" class="nl-slot__type">{{ typeText }}</span>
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
        :field-name="label"
        :required="required"
        :locked="timeline && state !== undefined && state !== 'own'"
        @update:model-value="emit('update:modelValue', $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.nl-slot { min-width: 0; max-width: 100%; }
.nl-slot__req { color: var(--danger); }
/* A narrow cell drops the type text first, then moves the badge and button to a second line; the name clips last. */
.nl-slot__head { flex-wrap: wrap; align-items: center; gap: var(--space-2); row-gap: var(--space-1); min-width: 0; }
.nl-slot__label { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nl-slot__state {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}
/* Text that does not fit wraps to a second line, which the fixed height hides; the empty first item keeps it right-aligned. */
.nl-slot__type { display: flex; flex: 1 1 0; flex-wrap: wrap; justify-content: flex-end; min-width: 0; height: 16px; overflow: hidden; white-space: nowrap; }
.nl-slot__type::before { content: ''; flex: 1 0 0; height: 100%; }
.nl-slot__field { min-width: 0; }
.nl-slot__field--invalid { border: 1px solid var(--danger); border-radius: var(--radius-md); }
</style>
