<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import { ROW_GAPS, useTimelineLayoutStore } from '@/stores/timelineLayout'

const layout = useTimelineLayoutStore()
const group = ref<HTMLElement>()
const label = useLabel()

const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

async function move(from: number, step: number) {
  const next = (from + step + ROW_GAPS.length) % ROW_GAPS.length
  await layout.setRowGap(ROW_GAPS[next]!)
  await nextTick()
  group.value?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
}

function onKeydown(e: KeyboardEvent, index: number) {
  const step = keys[e.key]
  if (step === undefined) return
  e.preventDefault()
  void move(index, step)
}
</script>

<template>
  <div class="nl-row-gap">
    <h3 id="settings-row-gap" class="nl-row-gap__title">{{ label('事件上下間距', 'Event row gap') }}</h3>
    <p id="settings-row-gap-note" class="nl-row-gap__note">
      {{ label('同一軌道上，上下兩個事件之間的空隙', 'Space between two events stacked on one lane') }}
    </p>
    <div
      ref="group"
      class="nl-row-gap__options"
      role="radiogroup"
      aria-labelledby="settings-row-gap"
      aria-describedby="settings-row-gap-note"
    >
      <button
        v-for="(gap, index) in ROW_GAPS"
        :key="gap"
        type="button"
        role="radio"
        class="nl-row-gap__option"
        :aria-checked="layout.rowGap === gap"
        :tabindex="layout.rowGap === gap ? 0 : -1"
        @click="layout.setRowGap(gap)"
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

.nl-row-gap__option:focus-visible {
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
  height: 16px;
  border: 1px solid var(--entity-event);
  border-radius: var(--radius-sm);
}

@media (prefers-reduced-motion: reduce) {
  .nl-row-gap__option {
    transition: none;
  }
}
</style>
