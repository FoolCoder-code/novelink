<script setup lang="ts">
import { computed } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import SegControl from '@/components/db/slots-designer/SegControl.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useSettingsStore, type FocusStatusBar } from '@/stores/settings'

const settings = useSettingsStore()
const label = useLabel()
const focusStatusChoices = computed(() => [
  { value: 'always', label: label('一律顯示', 'Always') },
  { value: 'message', label: label('有訊息時顯示', 'While there is a message') },
  { value: 'never', label: label('不顯示', 'Never') },
])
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
    <div class="nl-focus-status">
      <span id="focus-status-label" class="nl-focus-status__name">{{ label('專注模式的狀態列', 'Status bar in focus mode') }}</span>
      <InfoTip
        :text="label('有訊息時顯示：出錯或有通知時才出現，按一下訊息即可收起。不顯示：訊息會在離開專注模式後顯示。', 'While there is a message: it shows for an error or a notice, and a click on the message puts it away. Never: messages show once you leave focus mode.')"
      />
      <SegControl
        :label="label('專注模式的狀態列', 'Status bar in focus mode')"
        :items="focusStatusChoices"
        :model-value="settings.focusStatusBar"
        @update:model-value="settings.setFocusStatusBar($event as FocusStatusBar)"
      />
    </div>
  </SettingsCard>
</template>

<style scoped>
.nl-focus-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
}
.nl-focus-status__name {
  color: var(--ink);
  font-size: 14px;
}
</style>
