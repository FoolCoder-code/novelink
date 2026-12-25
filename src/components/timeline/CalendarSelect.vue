<script setup lang="ts">
import { useCalendarStore } from '@/stores/calendar'
import { useRulesetName } from '@/timeline/rulesetName'

/** The calendar id picked. The parent wraps it in a label. */
const model = defineModel<string>({ required: true })
defineProps<{ disabled?: boolean }>()

const calendar = useCalendarStore()
const nameOf = useRulesetName()
</script>

<template>
  <select class="nl-input" :value="model" :disabled="disabled" @change="model = ($event.target as HTMLSelectElement).value">
    <option v-for="ruleset in calendar.rulesets" :key="ruleset.id" :value="ruleset.id">{{ nameOf(ruleset) }}</option>
  </select>
</template>
