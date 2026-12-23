<script setup lang="ts">
import { onMounted } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { DATE_FORMATS, type DateFormat, useDateFormatStore } from '@/stores/dateFormat'

const dates = useDateFormatStore()
const label = useLabel()

onMounted(() => dates.load())

function onChange(event: Event) {
  return dates.setFormat((event.target as HTMLSelectElement).value as DateFormat)
}
</script>

<template>
  <SettingsCard
    heading-id="settings-date-format"
    :title="label('日期格式', 'Date format')"
    not-active
  >
    <select id="date-format" :value="dates.format" class="nl-input nl-date-format__select" aria-labelledby="settings-date-format" @change="onChange">
      <option v-for="format in DATE_FORMATS" :key="format" :value="format">{{ format }}</option>
    </select>
  </SettingsCard>
</template>

<style scoped>
.nl-date-format__select { width: 280px; }
</style>
