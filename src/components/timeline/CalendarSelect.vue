<script setup lang="ts">
import { useCalendarStore } from '@/stores/calendar'

/** The calendar id picked. The parent wraps it in a label. */
const model = defineModel<string>({ required: true })
defineProps<{ disabled?: boolean }>()

const calendar = useCalendarStore()
</script>

<template>
  <select class="nl-input" :value="model" :disabled="disabled" @change="model = ($event.target as HTMLSelectElement).value">
    <option v-for="ruleset in calendar.rulesets" :key="ruleset.id" :value="ruleset.id">{{ ruleset.name }}</option>
  </select>
</template>
