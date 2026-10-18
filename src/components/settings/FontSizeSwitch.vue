<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import { FONT_SCALES, type FontScaleKey, scaleOf, useFontSizeStore } from '@/stores/fontSize'

const fontSize = useFontSizeStore()
const group = ref<HTMLElement>()
const label = useLabel()

const options = computed<{ value: FontScaleKey; name: string }[]>(() => [
  { value: 'small', name: label('小', 'Small') },
  { value: 'default', name: label('預設', 'Default') },
  { value: 'medium', name: label('中', 'Medium') },
  { value: 'large', name: label('大', 'Large') },
  { value: 'extraLarge', name: label('特大', 'Extra large') },
])

const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

async function move(from: number, step: number) {
  const next = (from + step + options.value.length) % options.value.length
  fontSize.choice = options.value[next]!.value
  await nextTick()
  group.value?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
}

function onKeydown(e: KeyboardEvent, index: number) {
  const step = keys[e.key]
  if (step === undefined) return
  e.preventDefault()
  void move(index, step)
}

function percent(key: FontScaleKey): string {
  return `${Math.round(scaleOf(key) * 100)}%`
}
</script>

<template>
  <section class="nl-font-size" aria-labelledby="settings-font-size">
    <h2 id="settings-font-size" class="nl-font-size__title">{{ label('字型大小', 'Font size') }}</h2>
    <p id="settings-font-size-note" class="nl-font-size__note">{{ label('縮放整個介面', 'Scales the whole interface') }}</p>
    <div
      ref="group"
      class="nl-font-size__options"
      role="radiogroup"
      aria-labelledby="settings-font-size"
      aria-describedby="settings-font-size-note"
    >
      <button
        v-for="(option, index) in options"
        :key="option.value"
        type="button"
        role="radio"
        class="nl-font-size__option"
        :aria-labelledby="`font-size-${option.value}`"
        :aria-checked="fontSize.choice === option.value"
        :tabindex="fontSize.choice === option.value ? 0 : -1"
        @click="fontSize.choice = option.value"
        @keydown="onKeydown($event, index)"
      >
        <span class="nl-font-size__head">
          <span :id="`font-size-${option.value}`" class="nl-font-size__name">{{ option.name }}</span>
          <span class="nl-font-size__percent">{{ percent(option.value) }}</span>
        </span>
        <span class="nl-font-size__sample" :style="{ fontSize: `${15 * scaleOf(option.value)}px` }">
          {{ label('林默把外套拉到下巴，沒有回頭。', 'Lin Mo pulled his coat up to his chin.') }}
        </span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.nl-font-size {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 32px;
}

.nl-font-size__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.nl-font-size__note {
  margin: 0;
  font-size: 13px;
  color: var(--ink-muted);
}

.nl-font-size__options {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.nl-font-size__option {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 240px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  color: var(--ink);
  text-align: left;
  cursor: pointer;
  transition: border-color 120ms ease;
}

.nl-font-size__option[aria-checked='true'] {
  border-color: var(--accent-text);
}

.nl-font-size__option:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-font-size__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.nl-font-size__name {
  font-size: 13px;
  font-weight: 600;
}

.nl-font-size__percent {
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}

.nl-font-size__sample {
  display: block;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-3);
  color: var(--ink);
  font-family: var(--font-serif);
  line-height: 1.7;
}

@media (prefers-reduced-motion: reduce) {
  .nl-font-size__option {
    transition: none;
  }
}
</style>
