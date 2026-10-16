<script setup lang="ts">
import type { EntrySource } from '@/api/world'

export type EntryTab = 'profile' | 'relations' | 'appearances'

defineProps<{
  typeId: string
  entryId: string
  entryName: string
  typeName: string
  typeShape: string
  typeColor: string
  source: EntrySource
  tab: EntryTab
  canSave?: boolean
  saving?: boolean
}>()

defineEmits<{ save: [] }>()
</script>

<template>
  <header />
</template>
