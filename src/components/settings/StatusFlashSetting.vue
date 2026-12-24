<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { REDUCED_MOTION_REASON, useReducedMotion } from '@/composables/useReducedMotion'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
const label = useLabel()
// While the system asks for less motion these switches change nothing, so they dim and say why.
const reduced = useReducedMotion()
</script>

<template>
  <SettingsCard heading-id="settings-motion" :title="label('動態', 'Motion')">
    <div class="nl-switch" :class="{ 'nl-locked': reduced }" :aria-disabled="reduced ? 'true' : undefined">
      <label for="status-flash-gradual">{{ label('儲存與訊息的反色逐漸變回', 'Saves and messages fade back from inverted') }}</label>
      <InfoTip :text="reduced ? label(...REDUCED_MOTION_REASON) : label('關閉時瞬間變回；系統要求減少動態時一律瞬間', 'Off: turns back at once, as it always does when the system asks for less motion')" />
      <button
        id="status-flash-gradual"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="settings.flashGradual"
        :aria-disabled="reduced ? 'true' : undefined"
        :inert="reduced"
        @click="settings.setFlashGradual(!settings.flashGradual)"
      />
    </div>
    <div class="nl-switch" :class="{ 'nl-locked': reduced }" :aria-disabled="reduced ? 'true' : undefined">
      <label for="timeline-motion">{{ label('時間軸的折疊、展開與滑動動畫', 'Timeline folds, unfolds and slides with motion') }}</label>
      <InfoTip :text="reduced ? label(...REDUCED_MOTION_REASON) : label('關閉時直接到位；系統要求減少動態時一律直接到位', 'Off: everything moves at once, as it always does when the system asks for less motion')" />
      <button
        id="timeline-motion"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="settings.timelineMotion"
        :aria-disabled="reduced ? 'true' : undefined"
        :inert="reduced"
        @click="settings.setTimelineMotion(!settings.timelineMotion)"
      />
    </div>
  </SettingsCard>
</template>
