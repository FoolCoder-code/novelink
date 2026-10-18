<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import DateFormatSettings from '@/components/settings/DateFormatSettings.vue'
import DefaultPaths from '@/components/settings/DefaultPaths.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
const label = useLabel()

function toggleInspector() {
  return settings.setInspectorPersistent(!settings.inspectorPersistent)
}

function toggleHandleSync() {
  return settings.setHandleSyncByDefault(!settings.handleSyncByDefault)
}
</script>

<template>
  <div class="nl-general">
    <SettingsCard
      heading-id="settings-layout"
      :title="label('版面', 'Layout')"
      :subtitle="label('右側面板的顯示方式', 'How the right panel behaves')"
    >
      <div class="nl-switch">
        <InfoTip :text="label('關閉時，右側面板只在有內容時顯示', 'Shown only when it has content')" />
        <label for="inspector-persistent" class="nl-general__label">
          {{ label('右側面板常駐', 'Keep the right panel visible') }}
        </label>
        <button
          id="inspector-persistent"
          type="button"
          role="switch"
          class="nl-switch__track"
          :aria-checked="settings.inspectorPersistent"
          @click="toggleInspector"
        />
      </div>
    </SettingsCard>

    <SettingsCard
      heading-id="settings-entries"
      :title="label('條目', 'Entries')"
      :subtitle="label('新條目的預設值', 'Defaults for new entries')"
    >
      <div class="nl-switch">
        <InfoTip
          :text="label('開啟時，新建條目的 @handle 跟隨名稱；之後仍可在條目內個別關閉', 'On: new entries get an @handle that follows the name. You can still turn it off per entry')"
        />
        <label for="handle-sync-default" class="nl-general__label">
          {{ label('新條目的 @handle 跟隨名稱', 'New entries: @handle follows the name') }}
        </label>
        <button
          id="handle-sync-default"
          type="button"
          role="switch"
          class="nl-switch__track"
          :aria-checked="settings.handleSyncByDefault"
          @click="toggleHandleSync"
        />
      </div>
    </SettingsCard>

    <DateFormatSettings />
    <DefaultPaths />
  </div>
</template>

<style scoped>
.nl-general {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 640px;
}

.nl-general__label {
  color: var(--ink);
  cursor: pointer;
}
</style>
