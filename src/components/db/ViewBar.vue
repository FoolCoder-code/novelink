<script setup lang="ts">
export interface ViewBarOption {
  value: string
  label: string
}

defineProps<{
  groupOptions?: ViewBarOption[]
  sortOptions?: ViewBarOption[]
  viewOptions?: ViewBarOption[]
  group?: string
  sort?: string
  view?: string
}>()

defineEmits<{
  'update:group': [value: string]
  'update:sort': [value: string]
  'update:view': [value: string]
}>()
</script>

<template>
  <div />
</template>
