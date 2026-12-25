<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-vue-next'
import type { EffectiveRuleset } from '@/api/calendar'
import { useLabel } from '@/i18n/label'
import { useRulesetName } from '@/timeline/rulesetName'
import { originText } from './text'

const props = defineProps<{
  ruleset: EffectiveRuleset
  editable: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  selected: boolean
}>()

const nameOf = useRulesetName()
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
      <h3 :id="`ruleset-${ruleset.id}`" class="nl-ruleset-card__name">{{ nameOf(ruleset) }}</h3>
      <span class="nl-tag">{{ tag }}</span>
    </div>
    <p class="nl-ruleset-card__meta">{{ summary }}</p>
    <div class="nl-ruleset-card__actions">
      <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" :aria-pressed="selected" @click="emit('test')">
        {{ label('測試日期', 'Test a date') }}
      </button>
      <template v-if="editable">
        <button type="button" class="nl-btn nl-btn--sm nl-btn--ghost" :disabled="!canMoveUp" :aria-label="label('上移', 'Move up')" @click="emit('move', -1)">
          <ArrowUp aria-hidden="true" />
        </button>
        <button type="button" class="nl-btn nl-btn--sm nl-btn--ghost" :disabled="!canMoveDown" :aria-label="label('下移', 'Move down')" @click="emit('move', 1)">
          <ArrowDown aria-hidden="true" />
        </button>
        <button type="button" class="nl-btn nl-btn--sm nl-btn--ghost" @click="emit('edit')">
          <Pencil aria-hidden="true" />
          {{ label('編輯', 'Edit') }}
        </button>
        <button type="button" class="nl-btn nl-btn--sm nl-btn--ghost" @click="emit('delete')">
          <Trash2 aria-hidden="true" />
          {{ label('刪除', 'Delete') }}
        </button>
      </template>
      <span v-else class="nl-help">{{ label('唯讀', 'Read-only') }}</span>
    </div>
  </article>
</template>

<style scoped>
.nl-ruleset-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: var(--surface-0);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}

.nl-ruleset-card--selected {
  border-color: var(--accent);
}

.nl-ruleset-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.nl-ruleset-card__name {
  margin: 0;
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
  color: var(--ink);
}

.nl-ruleset-card__meta {
  margin: 0;
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-muted);
}

.nl-ruleset-card__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.nl-ruleset-card__actions svg {
  width: 14px;
  height: 14px;
}
</style>
