<script setup lang="ts">
import type { Value } from '@/db/slots'
import type { FieldProps } from '../types'

defineProps<FieldProps>()
defineEmits<{ 'update:modelValue': [value: Value] }>()
</script>

<template>
  <div />
</template>
