<script setup lang="ts">
import { onMounted } from 'vue'
import { useLabel } from '@/i18n/label'
import { DATE_FORMATS, type DateFormat, useDateFormatStore } from '@/stores/dateFormat'
import UiField from '@/ui/UiField.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiSelect from '@/ui/UiSelect.vue'

const dates = useDateFormatStore()
const label = useLabel()

onMounted(() => dates.load())

function onChange(value: string) {
  return dates.setFormat(value as DateFormat)
}
</script>

<template>
  <UiPanel
    heading-id="settings-date-format"
    :title="label('日期格式', 'Date format')"
    :subtitle="label('日期的顯示方式', 'How dates are shown')"
  >
    <div class="nl-date-format__field">
      <UiField :label="label('日期格式', 'Date format')" for="date-format">
        <UiSelect id="date-format" :model-value="dates.format" @update:model-value="onChange">
          <option v-for="format in DATE_FORMATS" :key="format" :value="format">
            {{ format }}
          </option>
        </UiSelect>
      </UiField>
    </div>
    <template #foot>{{ label('尚未啟用', 'Not active yet') }}</template>
  </UiPanel>
</template>

<style scoped>
.nl-date-format__field { max-width: 280px; }
</style>
