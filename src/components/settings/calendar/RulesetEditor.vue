<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'
import { parseCount, type DraftErrors, type RulesetDraft } from './rulesetDraft'

const model = defineModel<RulesetDraft>({ required: true })
const props = defineProps<{
  errors: DraftErrors
  /** Read from the saved ruleset. Null for a new one, which has none yet. */
  yearHours?: number | null
}>()

const label = useLabel()

function readCount(event: Event): number | null {
  return parseCount((event.target as HTMLInputElement).value)
}

const yearHoursText = computed(() => (props.yearHours == null ? '—' : String(props.yearHours)))

function addMonth() {
  model.value.months.push({ name: '', days: null })
}

function removeMonth(index: number) {
  model.value.months.splice(index, 1)
}

function moveMonth(index: number, delta: -1 | 1) {
  const months = model.value.months
  const target = index + delta
  if (target < 0 || target >= months.length) return
  const [moved] = months.splice(index, 1)
  months.splice(target, 0, moved!)
}
</script>

<template>
  <div class="nl-ruleset-editor">
    <div class="nl-field nl-ruleset-editor__field">
      <label class="nl-label" for="ruleset-name">{{ label('曆法名稱', 'Name') }}</label>
      <input
        id="ruleset-name"
        v-model="model.name"
        class="nl-input"
        type="text"
        :aria-invalid="errors.has('name')"
      />
    </div>

    <div class="nl-ruleset-editor__counts">
      <div class="nl-field nl-ruleset-editor__field">
        <label class="nl-label" for="ruleset-offset">{{ label('偏移(小時)', 'Offset (hours)') }}</label>
        <input
          id="ruleset-offset"
          class="nl-input"
          type="number"
          step="1"
          :value="model.offsetHours ?? ''"
          :aria-invalid="errors.has('offsetHours')"
          @input="model.offsetHours = readCount($event)"
        />
      </div>
      <div class="nl-field nl-ruleset-editor__field">
        <span id="ruleset-year-hours" class="nl-label">{{ label('每年總時數', 'Hours per year') }}</span>
        <output class="nl-ruleset-editor__year" aria-labelledby="ruleset-year-hours">{{ yearHoursText }}</output>
      </div>
    </div>

    <div class="nl-ruleset-editor__counts">
      <div class="nl-field nl-ruleset-editor__field">
        <label class="nl-label" for="ruleset-hours">{{ label('每日小時', 'Hours per day') }}</label>
        <input
          id="ruleset-hours"
          class="nl-input"
          type="number"
          min="1"
          step="1"
          :value="model.hoursPerDay ?? ''"
          :aria-invalid="errors.has('hoursPerDay')"
          @input="model.hoursPerDay = readCount($event)"
        />
      </div>
      <div class="nl-field nl-ruleset-editor__field">
        <label class="nl-label" for="ruleset-minutes">{{ label('每時分鐘', 'Minutes per hour') }}</label>
        <input
          id="ruleset-minutes"
          class="nl-input"
          type="number"
          min="1"
          step="1"
          :value="model.minutesPerHour ?? ''"
          :aria-invalid="errors.has('minutesPerHour')"
          @input="model.minutesPerHour = readCount($event)"
        />
      </div>
    </div>

    <section class="nl-ruleset-editor__months" aria-labelledby="ruleset-months-title">
      <h4 id="ruleset-months-title" class="nl-label">{{ label('月份', 'Months') }}</h4>
      <p class="nl-help">
        {{
          label(
            '固定天數無法表達閏年；內建公曆的閏年由程式處理。',
            'Fixed day counts cannot express leap years. The built-in Gregorian handles its leap years in code.',
          )
        }}
      </p>
      <ol class="nl-ruleset-editor__list" :class="{ 'nl-ruleset-editor__list--error': errors.has('months') }">
        <li v-for="(month, index) in model.months" :key="index" class="nl-ruleset-editor__row">
          <input
            v-model="month.name"
            class="nl-input"
            type="text"
            :aria-label="label(`第 ${index + 1} 月名稱`, `Month ${index + 1} name`)"
            :aria-invalid="errors.has(`month.name.${index}`)"
          />
          <input
            class="nl-input nl-ruleset-editor__days"
            type="number"
            min="1"
            step="1"
            :value="month.days ?? ''"
            :aria-label="label(`第 ${index + 1} 月天數`, `Month ${index + 1} days`)"
            :aria-invalid="errors.has(`month.days.${index}`)"
            @input="month.days = readCount($event)"
          />
          <button
            type="button"
            class="nl-btn nl-btn--xs nl-btn--ghost"
            :disabled="index === 0"
            :aria-label="label('上移', 'Move up')"
            @click="moveMonth(index, -1)"
          >
            <ArrowUp aria-hidden="true" />
          </button>
          <button
            type="button"
            class="nl-btn nl-btn--xs nl-btn--ghost"
            :disabled="index === model.months.length - 1"
            :aria-label="label('下移', 'Move down')"
            @click="moveMonth(index, 1)"
          >
            <ArrowDown aria-hidden="true" />
          </button>
          <button
            type="button"
            class="nl-btn nl-btn--xs nl-btn--ghost"
            :aria-label="label(`移除第 ${index + 1} 月`, `Remove month ${index + 1}`)"
            @click="removeMonth(index)"
          >
            <Trash2 aria-hidden="true" />
          </button>
        </li>
      </ol>
      <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="addMonth">
        {{ label('新增月份', 'Add month') }}
      </button>
    </section>
  </div>
</template>

<style scoped>
.nl-ruleset-editor {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.nl-ruleset-editor__field {
  width: 100%;
}

.nl-ruleset-editor__counts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.nl-ruleset-editor__months {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.nl-ruleset-editor__months h4 {
  margin: 0;
}

.nl-ruleset-editor__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 4px;
  border-radius: var(--radius-md);
  list-style: none;
}

.nl-ruleset-editor__list--error {
  box-shadow: inset 0 0 0 1px var(--danger);
}

.nl-ruleset-editor__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 80px repeat(3, auto);
  align-items: center;
  gap: 4px;
}

.nl-ruleset-editor__days {
  font-family: var(--font-mono);
  font-size: 11px;
}

.nl-ruleset-editor__year {
  min-height: var(--control-md);
  display: flex;
  align-items: center;
  font-variant-numeric: tabular-nums;
}

.nl-ruleset-editor .nl-input[aria-invalid='true'] {
  border-color: var(--danger);
}

.nl-ruleset-editor svg {
  width: 14px;
  height: 14px;
}
</style>
