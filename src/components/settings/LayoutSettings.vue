<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
const label = useLabel()
</script>

<template>
  <SettingsCard heading-id="settings-layout" :title="label('版面', 'Layout')">
    <div class="nl-switch">
      <label for="inspector-persistent">{{ label('右側面板常駐', 'Keep the right panel visible') }}</label>
      <InfoTip
        :text="label('關閉時，右側面板只在有內容時顯示', 'Shown only when it has content')"
      />
      <button
        id="inspector-persistent"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="settings.inspectorPersistent"
        @click="settings.setInspectorPersistent(!settings.inspectorPersistent)"
      />
    </div>
    <div class="nl-switch">
      <label for="write-aside-hidden">{{ label('寫作頁不顯示右側面板', 'No right panel on the writing page') }}</label>
      <InfoTip
        :text="label('時間軸與關係圖的右側面板不受影響', 'The timeline and the graph keep theirs')"
      />
      <button
        id="write-aside-hidden"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="settings.writeAsideHidden"
        @click="settings.setWriteAsideHidden(!settings.writeAsideHidden)"
      />
    </div>
  </SettingsCard>
</template>
