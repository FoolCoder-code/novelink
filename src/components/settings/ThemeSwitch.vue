<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import { type ThemeChoice, useThemeStore } from '@/stores/theme'

const theme = useThemeStore()
const group = ref<HTMLElement>()
const label = useLabel()

const options = computed<{ value: ThemeChoice; label: string }[]>(() => [
  { value: 'light', label: label('淺色', 'Light') },
  { value: 'dark', label: label('深色', 'Dark') },
  { value: 'system', label: label('跟隨系統', 'System') },
])

const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

async function move(from: number, step: number) {
  const next = (from + step + options.value.length) % options.value.length
  theme.choice = options.value[next]!.value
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
  <section class="nl-appearance" aria-labelledby="settings-appearance">
    <h2 id="settings-appearance" class="nl-appearance__sr">{{ label('外觀', 'Appearance') }}</h2>
    <div ref="group" class="nl-seg" role="radiogroup" aria-labelledby="settings-appearance">
      <button
        v-for="(option, index) in options"
        :key="option.value"
        type="button"
        role="radio"
        class="nl-seg__item"
        :aria-checked="theme.choice === option.value"
        :tabindex="theme.choice === option.value ? 0 : -1"
        @click="theme.choice = option.value"
        @keydown="onKeydown($event, index)"
      >
        {{ option.label }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.nl-appearance {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* The tab already shows the title; this heading only names the group for screen readers. */
.nl-appearance__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.nl-appearance .nl-seg {
  align-self: flex-start;
}
</style>
