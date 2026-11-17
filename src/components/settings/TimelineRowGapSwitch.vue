<script setup lang="ts">
import { ref } from 'vue'
import { labelNow, useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { isRowGap, MAX_ROW_GAP, MIN_ROW_GAP, useTimelineLayoutStore } from '@/stores/timelineLayout'
import UiChoice from '@/ui/UiChoice.vue'
import UiInput from '@/ui/UiInput.vue'
import UiSlider from '@/ui/UiSlider.vue'

const layout = useTimelineLayoutStore()
const toast = useToastStore()
const invalid = ref(false)
const label = useLabel()

const PRESETS = [0, 2, 16, 28, 40]

async function apply(gap: number) {
  invalid.value = false
  if (gap !== layout.rowGap) await layout.setRowGap(gap)
}

/** A typed gap counts only as a whole number in range. Anything else keeps the saved gap and says why. */
async function commit(event: Event) {
  const field = event.target as HTMLInputElement
  const text = field.value.trim()
  const gap = text === '' ? NaN : Number(text)
  if (!isRowGap(gap)) {
    invalid.value = true
    field.value = String(layout.rowGap)
    toast.push(labelNow(`列距須為 ${MIN_ROW_GAP} 到 ${MAX_ROW_GAP} 的整數`, `Row gap must be a whole number from ${MIN_ROW_GAP} to ${MAX_ROW_GAP}`))
    return
  }
  await apply(gap)
}

async function onSlide(value: number) {
  await apply(value)
}
</script>

<template>
  <div class="nl-row-gap">
    <h3 id="settings-row-gap" class="nl-row-gap__title">{{ label('列與列的空隙', 'Row gap') }}</h3>
    <p id="settings-row-gap-note" class="nl-row-gap__note">
      {{ label('同一軌道上，相鄰兩列之間的空隙（px）；點事件的列不會更近', 'Empty space between stacked rows on one lane, in px; point rows never sit closer') }}
    </p>
    <div class="nl-row-gap__entry">
      <UiInput
        type="number"
        class="nl-row-gap__number"
        :min="MIN_ROW_GAP"
        :max="MAX_ROW_GAP"
        step="1"
        :model-value="String(layout.rowGap)"
        :aria-label="label('列與列的空隙（px）', 'Row gap (px)')"
        :invalid="invalid"
        @keydown.enter.prevent="commit"
        @blur="commit"
      />
      <UiSlider
        :min="MIN_ROW_GAP"
        :max="MAX_ROW_GAP"
        :step="1"
        :model-value="layout.rowGap"
        :aria-label="label('列與列的空隙（滑桿）', 'Row gap (slider)')"
        @update:model-value="onSlide"
      />
    </div>
    <UiChoice
      :model-value="String(layout.rowGap)"
      :options="PRESETS.map((gap) => ({ value: String(gap), label: `${gap}px` }))"
      labelledby="settings-row-gap"
      describedby="settings-row-gap-note"
      @update:model-value="apply(Number($event))"
    />
    <div class="nl-row-gap__preview" :style="{ gap: `${layout.rowGap}px` }" aria-hidden="true">
      <span class="nl-row-gap__ev" />
      <span class="nl-row-gap__ev" />
      <span class="nl-row-gap__ev" />
    </div>
  </div>
</template>

<style scoped>
.nl-row-gap { display: flex; flex-direction: column; gap: var(--cat-space-2); }
.nl-row-gap__title { margin: 0; font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); }
.nl-row-gap__note { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.nl-row-gap__entry { display: flex; align-items: center; gap: var(--cat-space-3); }
.nl-row-gap__number { width: 72px; flex: none; font-family: var(--cat-font-mono); }
.nl-row-gap__preview { display: flex; flex-direction: column; padding: var(--cat-space-2); border: 1px solid var(--cat-line); background: var(--cat-bg); }
.nl-row-gap__ev { display: block; height: 10px; background: var(--cat-ink); }
</style>
