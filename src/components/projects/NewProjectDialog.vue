<script setup lang="ts">
import type { GroupRecord } from '@/api/registry'

defineProps<{
  open: boolean
  groups: GroupRecord[]
}>()

defineEmits<{
  close: []
  created: [kind: 'project' | 'group']
}>()
</script>

<template>
  <div v-if="open" role="dialog" aria-modal="true" aria-label="新增專案 New project" />
</template>
