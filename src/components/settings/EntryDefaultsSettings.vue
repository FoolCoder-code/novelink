<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
const label = useLabel()
</script>

<template>
  <SettingsCard heading-id="settings-entries" :title="label('新條目', 'New entries')">
    <div class="nl-switch">
      <label for="handle-sync-default">{{ label('新條目的 @handle 跟隨名稱', 'New entries: @handle follows the name') }}</label>
      <InfoTip
        :text="label('開啟時，新建條目的 @handle 跟隨名稱；之後仍可在條目內個別關閉', 'On: new entries get an @handle that follows the name. You can still turn it off per entry')"
      />
      <button
        id="handle-sync-default"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="settings.handleSyncByDefault"
        @click="settings.setHandleSyncByDefault(!settings.handleSyncByDefault)"
      />
    </div>
  </SettingsCard>
</template>
