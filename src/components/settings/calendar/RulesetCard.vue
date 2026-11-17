<script setup lang="ts">
import { computed } from 'vue'
import type { EffectiveRuleset } from '@/api/calendar'
import { useLabel } from '@/i18n/label'
import { originText } from './text'
import UiButton from '@/ui/UiButton.vue'
import UiIcon from '@/ui/UiIcon.vue'
import UiIconButton from '@/ui/UiIconButton.vue'
import UiTag from '@/ui/UiTag.vue'

const props = defineProps<{
  ruleset: EffectiveRuleset
  editable: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  selected: boolean
}>()

const emit = defineEmits<{
  test: []
  edit: []
  delete: []
  move: [delta: -1 | 1]
}>()

const label = useLabel()

const tag = computed(() => originText(props.ruleset.origin, label))
const summary = computed(() => {
  const { months, hoursPerDay, minutesPerHour, yearHours } = props.ruleset
  return [
    `${months.length} ${label('個月', 'months')}`,
    `${hoursPerDay} ${label('時/日', 'h/day')}`,
    `${minutesPerHour} ${label('分/時', 'min/h')}`,
    `${yearHours} ${label('時/年', 'h/year')}`,
  ].join(' · ')
})
</script>

<template>
  <article class="nl-ruleset-card" :class="{ 'nl-ruleset-card--selected': selected }" :aria-labelledby="`ruleset-${ruleset.id}`">
    <div class="nl-ruleset-card__head">
      <h3 :id="`ruleset-${ruleset.id}`" class="nl-ruleset-card__name">{{ ruleset.name }}</h3>
      <UiTag>{{ tag }}</UiTag>
    </div>
    <p class="nl-ruleset-card__meta">{{ summary }}</p>
    <div class="nl-ruleset-card__actions">
      <UiButton :aria-pressed="selected" @click="emit('test')">{{ label('測試日期', 'Test a date') }}</UiButton>
      <template v-if="editable">
        <UiIconButton icon="arrow-up" :disabled="!canMoveUp" :label="label('上移', 'Move up')" @click="emit('move', -1)" />
        <UiIconButton icon="arrow-down" :disabled="!canMoveDown" :label="label('下移', 'Move down')" @click="emit('move', 1)" />
        <UiButton variant="ghost" @click="emit('edit')"><UiIcon name="pencil" />{{ label('編輯', 'Edit') }}</UiButton>
        <UiButton variant="ghost" @click="emit('delete')"><UiIcon name="trash" />{{ label('刪除', 'Delete') }}</UiButton>
      </template>
      <span v-else class="nl-help">{{ label('唯讀', 'Read-only') }}</span>
    </div>
  </article>
</template>

<style scoped>
.nl-ruleset-card {
  display: flex;
  flex-direction: column;
  gap: var(--cat-space-2);
  padding: var(--cat-space-3);
  border: 1px solid var(--cat-line);
  border-radius: var(--cat-radius);
  background: var(--cat-bg);
}

/* The chosen card is told by a heavier, inked frame, not by a hue alone. */
.nl-ruleset-card--selected { border: 2px solid var(--cat-ink); padding: calc(var(--cat-space-3) - 1px); }

.nl-ruleset-card__head { display: flex; align-items: center; justify-content: space-between; gap: var(--cat-space-2); }
.nl-ruleset-card__name { min-width: 0; margin: 0; font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); overflow-wrap: anywhere; }
.nl-ruleset-card__meta { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }
.nl-ruleset-card__actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cat-space-2); }
.nl-help { color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
</style>
