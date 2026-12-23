<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
const label = useLabel()
</script>

<template>
  <SettingsCard heading-id="settings-motion" :title="label('動態', 'Motion')">
    <div class="nl-switch">
      <label for="status-flash-gradual">{{ label('儲存與訊息的反色逐漸變回', 'Saves and messages fade back from inverted') }}</label>
      <InfoTip :text="label('關閉時瞬間變回；系統要求減少動態時一律瞬間', 'Off: turns back at once, as it always does when the system asks for less motion')" />
      <button
        id="status-flash-gradual"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="settings.flashGradual"
        @click="settings.setFlashGradual(!settings.flashGradual)"
      />
    </div>
    <div class="nl-switch">
      <label for="timeline-motion">{{ label('時間軸的折疊、展開與滑動動畫', 'Timeline folds, unfolds and slides with motion') }}</label>
      <InfoTip :text="label('關閉時直接到位；系統要求減少動態時一律直接到位', 'Off: everything moves at once, as it always does when the system asks for less motion')" />
      <button
        id="timeline-motion"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="settings.timelineMotion"
        @click="settings.setTimelineMotion(!settings.timelineMotion)"
      />
    </div>
  </SettingsCard>
</template>
