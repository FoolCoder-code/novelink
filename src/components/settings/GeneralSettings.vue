<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import DefaultPaths from '@/components/settings/DefaultPaths.vue'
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
    <section class="nl-general__section" aria-labelledby="settings-layout">
      <h2 id="settings-layout" class="nl-general__heading">{{ label('版面', 'Layout') }}</h2>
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
    </section>

    <section class="nl-general__section" aria-labelledby="settings-entries">
      <h2 id="settings-entries" class="nl-general__heading">{{ label('條目', 'Entries') }}</h2>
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
    </section>

    <DefaultPaths />
  </div>
</template>

<style scoped>
.nl-general {
  display: flex;
  flex-direction: column;
  gap: 32px;
}

.nl-general__heading {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.nl-general__label {
  color: var(--ink);
  cursor: pointer;
}
</style>
