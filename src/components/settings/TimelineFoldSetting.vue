<script setup lang="ts">
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { computed, ref } from 'vue'
import { labelNow, useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { isFoldUnits, MAX_FOLD_UNITS, MIN_FOLD_UNITS, useTimelineLayoutStore } from '@/stores/timelineLayout'

/** `fold`: how far a lane looks for events before it folds. `height`: how far it looks when it sizes itself to them. */
const props = withDefaults(defineProps<{ kind?: 'fold' | 'height' }>(), { kind: 'fold' })
const layout = useTimelineLayoutStore()
const current = () => (props.kind === 'fold' ? layout.foldUnits : layout.heightUnits)
const text = computed(() =>
  props.kind === 'fold'
    ? {
        id: 'settings-fold',
        title: label('自動折疊', 'Auto fold'),
        info: label('軌道或曆法在畫面前後各一個畫面寬、再加上這麼多個當前刻度單位內都沒有事件時，自動折疊', 'A lane or calendar folds itself when it has no events within one screen plus this many current-scale units on either side'),
        field: label('自動折疊的額外單位數', 'Extra units before auto fold'),
      }
    : {
        id: 'settings-lane-height',
        title: label('軌道高度', 'Lane height'),
        info: label('軌道只留出畫面內、再加上畫面外左右各這麼多個當前刻度單位內的事件所需的列', 'A lane makes room only for the rows its events need within the view and this many current-scale units on either side'),
        field: label('軌道高度的額外單位數', 'Extra units for lane height'),
      },
)
const toast = useToastStore()
const label = useLabel()
const field = ref<HTMLInputElement>()
const invalid = ref(false)

/** A typed count counts only as a whole number in range. Anything else keeps the saved count and says why. */
async function commit() {
  const text = field.value!.value.trim()
  const units = text === '' ? NaN : Number(text)
  if (!isFoldUnits(units)) {
    invalid.value = true
    field.value!.value = String(current())
    toast.push(labelNow(`單位數須為 ${MIN_FOLD_UNITS} 到 ${MAX_FOLD_UNITS} 的整數`, `Units must be a whole number from ${MIN_FOLD_UNITS} to ${MAX_FOLD_UNITS}`))
    return
  }
  invalid.value = false
  if (units === current()) return
  await (props.kind === 'fold' ? layout.setFoldUnits(units) : layout.setHeightUnits(units))
}
</script>

<template>
  <SettingsCard :heading-id="text.id" :title="text.title" :info="text.info">
    <input
      ref="field"
      type="number"
      class="nl-input nl-fold__number"
      :min="MIN_FOLD_UNITS"
      :max="MAX_FOLD_UNITS"
      step="1"
      :value="current()"
      :aria-label="text.field"
      :aria-describedby="`${text.id}-info`"
      :aria-invalid="invalid"
      @keydown.enter.prevent="commit"
      @blur="commit"
    />
  </SettingsCard>
</template>

<style scoped>
.nl-fold__number { width: 72px; height: 32px; font-family: var(--font-mono); font-size: 11px; }
</style>
