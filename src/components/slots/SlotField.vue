<script setup lang="ts">
import type { SlotKind } from '@/api/world'
import type { Options, Value } from '@/db/slots'
import type { FieldState, RelationLookup } from './types'

defineProps<{
  label: string
  kind: SlotKind
  options: Options
  modelValue: Value
  state?: FieldState
  groupName?: string
  lookup?: RelationLookup
  error?: string | null
}>()

defineEmits<{
  'update:modelValue': [value: Value]
  override: []
  revert: []
}>()
</script>

<template>
  <div />
</template>
