<script setup lang="ts">
import { onMounted } from 'vue'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'

/** The calendar id picked. The parent wraps it in a label. */
const model = defineModel<string>({ required: true })
defineProps<{ disabled?: boolean }>()

const calendar = useCalendarStore()
const toast = useToastStore()

onMounted(async () => {
  if (calendar.rulesets.length > 0) return
  try {
    await calendar.load()
  } catch (error) {
    toast.pushError(error)
  }
})
</script>

<template>
  <select class="nl-input" :value="model" :disabled="disabled" @change="model = ($event.target as HTMLSelectElement).value">
    <option v-for="ruleset in calendar.rulesets" :key="ruleset.id" :value="ruleset.id">{{ ruleset.name }}</option>
  </select>
</template>
