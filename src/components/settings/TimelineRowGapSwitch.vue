<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { labelNow, useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { isRowGap, MAX_ROW_GAP, MIN_ROW_GAP, useTimelineLayoutStore } from '@/stores/timelineLayout'

const layout = useTimelineLayoutStore()
const toast = useToastStore()
const group = ref<HTMLElement>()
const field = ref<HTMLInputElement>()
const invalid = ref(false)
const label = useLabel()

const PRESETS = [0, 2, 16, 28, 40]
const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

async function apply(gap: number) {
  invalid.value = false
  if (gap !== layout.rowGap) await layout.setRowGap(gap)
}

async function move(from: number, step: number) {
  const next = (from + step + PRESETS.length) % PRESETS.length
  await apply(PRESETS[next]!)
  await nextTick()
  group.value?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
}

function onKeydown(e: KeyboardEvent, index: number) {
  const step = keys[e.key]
  if (step === undefined) return
  e.preventDefault()
  void move(index, step)
}

/** A typed gap counts only as a whole number in range. Anything else keeps the saved gap and says why. */
async function commit() {
  const text = field.value!.value.trim()
  const gap = text === '' ? NaN : Number(text)
  if (!isRowGap(gap)) {
    invalid.value = true
    field.value!.value = String(layout.rowGap)
    toast.push(labelNow(`列距須為 ${MIN_ROW_GAP} 到 ${MAX_ROW_GAP} 的整數`, `Row gap must be a whole number from ${MIN_ROW_GAP} to ${MAX_ROW_GAP}`))
    return
  }
  await apply(gap)
}

async function onSlide(e: Event) {
  await apply(Number((e.target as HTMLInputElement).value))
}
</script>

<template>
  <div class="nl-row-gap">
    <h3 id="settings-row-gap" class="nl-row-gap__title">{{ label('列與列的空隙', 'Row gap') }}</h3>
    <p id="settings-row-gap-note" class="nl-row-gap__note">
      {{ label('同一軌道上，相鄰兩列之間的空隙（px）；點事件的列不會更近', 'Empty space between stacked rows on one lane, in px; point rows never sit closer') }}
    </p>
    <div class="nl-row-gap__entry">
      <input
        ref="field"
        type="number"
        class="nl-input nl-row-gap__number"
        :min="MIN_ROW_GAP"
        :max="MAX_ROW_GAP"
        step="1"
        :value="layout.rowGap"
        :aria-label="label('列與列的空隙（px）', 'Row gap (px)')"
        :aria-invalid="invalid"
        @keydown.enter.prevent="commit"
        @blur="commit"
      />
      <input
        type="range"
        class="nl-row-gap__slider"
        :min="MIN_ROW_GAP"
        :max="MAX_ROW_GAP"
        step="1"
        :value="layout.rowGap"
        :aria-label="label('列與列的空隙（滑桿）', 'Row gap (slider)')"
        @input="onSlide"
      />
    </div>
    <div
      ref="group"
      class="nl-row-gap__options"
      role="radiogroup"
      aria-labelledby="settings-row-gap"
      aria-describedby="settings-row-gap-note"
    >
      <button
        v-for="(gap, index) in PRESETS"
        :key="gap"
        type="button"
        role="radio"
        class="nl-row-gap__option"
        :aria-checked="layout.rowGap === gap"
        :tabindex="layout.rowGap === gap ? 0 : -1"
        @click="apply(gap)"
        @keydown="onKeydown($event, index)"
      >{{ gap }}px</button>
    </div>
    <div class="nl-row-gap__preview" :style="{ gap: `${layout.rowGap}px` }" aria-hidden="true">
      <span class="nl-row-gap__ev" />
      <span class="nl-row-gap__ev" />
      <span class="nl-row-gap__ev" />
    </div>
  </div>
</template>

<style scoped>
.nl-row-gap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.nl-row-gap__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.nl-row-gap__note {
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
}

.nl-row-gap__entry {
  display: flex;
  align-items: center;
  gap: 12px;
}

.nl-row-gap__number {
  width: 72px;
  height: 32px;
  font-family: var(--font-mono);
  font-size: 11px;
}

.nl-row-gap__number[aria-invalid='true'] {
  border-color: var(--danger);
}

.nl-row-gap__slider {
  flex: 1;
  min-width: 0;
  accent-color: var(--accent-text);
}

.nl-row-gap__options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.nl-row-gap__option {
  min-width: 56px;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  background: var(--surface-3);
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 11px;
  cursor: pointer;
  transition: border-color 120ms ease;
}

.nl-row-gap__option[aria-checked='true'] {
  border-color: var(--accent-text);
  color: var(--accent-text);
}

.nl-row-gap__option:focus-visible,
.nl-row-gap__number:focus-visible,
.nl-row-gap__slider:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-row-gap__preview {
  display: flex;
  flex-direction: column;
  width: 160px;
  padding: 12px;
  border-radius: var(--radius-sm);
  background: var(--surface-3);
}

.nl-row-gap__ev {
  display: block;
  height: 28px;
  border: 1px solid var(--entity-event);
  border-radius: var(--radius-sm);
}

@media (prefers-reduced-motion: reduce) {
  .nl-row-gap__option {
    transition: none;
  }
}
</style>
