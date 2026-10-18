<script setup lang="ts">
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useFileUpdatesStore } from '@/stores/fileUpdates'

const updates = useFileUpdatesStore()
const label = useLabel()

function toggleAutoCheck() {
  return updates.setAutoCheck(!updates.autoCheck)
}
</script>

<template>
  <SettingsCard
    heading-id="settings-updates"
    :title="label('更新', 'Updates')"
    :subtitle="label('更新檢查的偏好', 'Update check preference')"
    not-active
  >
    <div class="nl-switch">
      <label for="updates-auto-check" class="nl-updates__label">
        {{ label('自動檢查更新', 'Check for updates automatically') }}
      </label>
      <button
        id="updates-auto-check"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="updates.autoCheck"
        @click="toggleAutoCheck"
      />
    </div>
  </SettingsCard>
</template>

<style scoped>
.nl-updates__label {
  color: var(--ink);
  cursor: pointer;
}
</style>
