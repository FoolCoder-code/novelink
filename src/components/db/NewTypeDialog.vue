<script setup lang="ts">
defineProps<{ open: boolean }>()
defineEmits<{
  close: []
  created: [typeId: string]
}>()
</script>

<template>
  <div v-if="open" role="dialog" aria-modal="true" aria-label="新增類型 New type" />
</template>
