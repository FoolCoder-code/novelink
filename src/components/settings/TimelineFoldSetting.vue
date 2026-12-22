<script setup lang="ts">
import { ref } from 'vue'
import { labelNow, useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { isFoldUnits, MAX_FOLD_UNITS, MIN_FOLD_UNITS, useTimelineLayoutStore } from '@/stores/timelineLayout'

const layout = useTimelineLayoutStore()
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
    field.value!.value = String(layout.foldUnits)
    toast.push(labelNow(`單位數須為 ${MIN_FOLD_UNITS} 到 ${MAX_FOLD_UNITS} 的整數`, `Units must be a whole number from ${MIN_FOLD_UNITS} to ${MAX_FOLD_UNITS}`))
    return
  }
  invalid.value = false
  if (units !== layout.foldUnits) await layout.setFoldUnits(units)
}
</script>

<template>
  <div class="nl-fold">
    <h3 id="settings-fold" class="nl-fold__title">{{ label('自動折疊', 'Auto fold') }}</h3>
    <p id="settings-fold-note" class="nl-fold__note">
      {{ label('軌道或曆法在畫面前後各一個畫面寬、再加上這麼多個當前刻度單位內都沒有事件時，自動折疊', 'A lane or calendar folds itself when it has no events within one screen plus this many current-scale units on either side') }}
    </p>
    <input
      ref="field"
      type="number"
      class="nl-input nl-fold__number"
      :min="MIN_FOLD_UNITS"
      :max="MAX_FOLD_UNITS"
      step="1"
      :value="layout.foldUnits"
      :aria-label="label('自動折疊的額外單位數', 'Extra units before auto fold')"
      :aria-describedby="'settings-fold-note'"
      :aria-invalid="invalid"
      @keydown.enter.prevent="commit"
      @blur="commit"
    />
  </div>
</template>

<style scoped>
.nl-fold { display: flex; flex-direction: column; gap: 8px; }
.nl-fold__title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
.nl-fold__note { margin: 0; font-size: 12px; color: var(--ink-muted); }
.nl-fold__number { width: 96px; }
</style>
