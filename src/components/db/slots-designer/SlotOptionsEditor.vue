<script setup lang="ts">
import type { SlotKind } from '@/api/world'
import type { Options } from '@/db/slots'

export interface TypeChoice {
  id: string
  name: string
}

defineProps<{
  kind: SlotKind
  options: Options
  /** Types a RELATION slot can point at. */
  typeChoices?: TypeChoice[]
  disabled?: boolean
}>()

defineEmits<{ 'update:options': [options: Options] }>()
</script>

<template>
  <div />
</template>
