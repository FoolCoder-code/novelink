<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import { useFileUpdatesStore } from '@/stores/fileUpdates'
import UiPanel from '@/ui/UiPanel.vue'
import UiSwitchRow from '@/ui/UiSwitchRow.vue'

const updates = useFileUpdatesStore()
const label = useLabel()

function toggleAutoCheck() {
  return updates.setAutoCheck(!updates.autoCheck)
}
</script>

<template>
  <UiPanel
    heading-id="settings-updates"
    :title="label('更新', 'Updates')"
    :subtitle="label('更新檢查的偏好', 'Update check preference')"
  >
    <UiSwitchRow
      id="updates-auto-check"
      :label="label('自動檢查更新', 'Check for updates automatically')"
      :model-value="updates.autoCheck"
      @update:model-value="toggleAutoCheck"
    />
    <template #foot>{{ label('尚未啟用', 'Not active yet') }}</template>
  </UiPanel>
</template>
