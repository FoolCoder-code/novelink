<script setup lang="ts">
import { computed } from 'vue'
import { formatDateRange, type DateRangeValue } from '@/db/slots'
import type { FieldProps } from '../types'

const props = defineProps<FieldProps>()

const text = computed(() => formatDateRange(props.modelValue as DateRangeValue | null))
</script>

<template>
  <span :id="inputId" class="nl-date-range" :aria-label="ariaLabel">{{ text }}</span>
</template>
