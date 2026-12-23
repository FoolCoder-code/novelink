<script setup lang="ts">
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { ref } from 'vue'
import { labelNow, useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { isLaneUnits, MAX_LANE_UNITS, MIN_LANE_UNITS, useTimelineLayoutStore } from '@/stores/timelineLayout'

/** How far past the view a lane looks: it folds when it has no events there, and makes room for the ones it has. */
const layout = useTimelineLayoutStore()
const toast = useToastStore()
const label = useLabel()
const field = ref<HTMLInputElement>()
const invalid = ref(false)

/** A typed count counts only as a whole number in range. Anything else keeps the saved count and says why. */
async function commit() {
  const text = field.value!.value.trim()
  const units = text === '' ? NaN : Number(text)
  if (!isLaneUnits(units)) {
    invalid.value = true
    field.value!.value = String(layout.laneUnits)
    toast.push(labelNow(`單位數須為 ${MIN_LANE_UNITS} 到 ${MAX_LANE_UNITS} 的整數`, `Units must be a whole number from ${MIN_LANE_UNITS} to ${MAX_LANE_UNITS}`))
    return
  }
  invalid.value = false
  if (units !== layout.laneUnits) await layout.setLaneUnits(units)
}
</script>

<template>
  <SettingsCard
    heading-id="settings-lane-range"
    :title="label('軌道範圍', 'Lane range')"
    :info="label('軌道看畫面內、再加上畫面外左右各這麼多個當前刻度單位：範圍內沒有事件就自動折疊，有事件就只留出它們所需的列', 'A lane looks at the view and this many current-scale units on either side: it folds itself with no events there, and makes room only for the rows of those it has')"
  >
    <input
      ref="field"
      type="number"
      class="nl-input nl-fold__number"
      :min="MIN_LANE_UNITS"
      :max="MAX_LANE_UNITS"
      step="1"
      :value="layout.laneUnits"
      :aria-label="label('軌道範圍的額外單位數', 'Extra units for the lane range')"
      aria-describedby="settings-lane-range-info"
      :aria-invalid="invalid"
      @keydown.enter.prevent="commit"
      @blur="commit"
    />
  </SettingsCard>
</template>

<style scoped>
.nl-fold__number { width: 72px; height: 32px; font-family: var(--font-mono); font-size: 11px; }
</style>
