<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import { type ThemeChoice, useThemeStore } from '@/stores/theme'
import UiChoice from '@/ui/UiChoice.vue'
import UiPanel from '@/ui/UiPanel.vue'

const theme = useThemeStore()
const label = useLabel()

const options = computed<{ value: ThemeChoice; label: string }[]>(() => [
  { value: 'light', label: label('淺色', 'Light') },
  { value: 'dark', label: label('深色', 'Dark') },
  { value: 'system', label: label('跟隨系統', 'System') },
])

</script>
<template>
  <UiPanel heading-id="settings-appearance" :title="label('主題', 'Theme')">
    <UiChoice
      :model-value="theme.choice"
      :options="options"
      labelledby="settings-appearance"
      @update:model-value="theme.choice = $event as ThemeChoice"
    />
  </UiPanel>
</template>
