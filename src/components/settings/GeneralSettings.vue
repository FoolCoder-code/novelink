<script setup lang="ts">
import DateFormatSettings from '@/components/settings/DateFormatSettings.vue'
import DefaultPaths from '@/components/settings/DefaultPaths.vue'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'
import UiPanel from '@/ui/UiPanel.vue'
import UiSwitchRow from '@/ui/UiSwitchRow.vue'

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
    <UiPanel
      heading-id="settings-layout"
      :title="label('版面', 'Layout')"
      :subtitle="label('右側面板的顯示方式', 'How the right panel behaves')"
    >
      <UiSwitchRow
        id="inspector-persistent"
        :label="label('右側面板常駐', 'Keep the right panel visible')"
        :hint="label('關閉時，右側面板只在有內容時顯示', 'Shown only when it has content')"
        :model-value="settings.inspectorPersistent"
        @update:model-value="toggleInspector"
      />
    </UiPanel>

    <UiPanel
      heading-id="settings-entries"
      :title="label('條目', 'Entries')"
      :subtitle="label('新條目的預設值', 'Defaults for new entries')"
    >
      <UiSwitchRow
        id="handle-sync-default"
        :label="label('新條目的 @handle 跟隨名稱', 'New entries: @handle follows the name')"
        :hint="label('開啟時，新建條目的 @handle 跟隨名稱；之後仍可在條目內個別關閉', 'On: new entries get an @handle that follows the name. You can still turn it off per entry')"
        :model-value="settings.handleSyncByDefault"
        @update:model-value="toggleHandleSync"
      />
    </UiPanel>

    <DateFormatSettings />
    <DefaultPaths />
  </div>
</template>

<style scoped>
.nl-general { display: flex; flex-direction: column; gap: var(--cat-space-4); max-width: 640px; }
</style>
