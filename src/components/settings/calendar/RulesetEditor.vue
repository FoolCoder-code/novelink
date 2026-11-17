<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import { parseCount, type DraftErrors, type RulesetDraft } from './rulesetDraft'
import UiButton from '@/ui/UiButton.vue'
import UiField from '@/ui/UiField.vue'
import UiIconButton from '@/ui/UiIconButton.vue'
import UiInput from '@/ui/UiInput.vue'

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
    <UiField :label="label('曆法名稱', 'Name')" for="ruleset-name" :invalid="errors.has('name')">
      <UiInput id="ruleset-name" v-model="model.name" type="text" :invalid="errors.has('name')" />
    </UiField>

    <div class="nl-ruleset-editor__counts">
        <UiField :label="label('偏移(小時)', 'Offset (hours)')" for="ruleset-offset" :invalid="errors.has('offsetHours')">
          <UiInput
            id="ruleset-offset"
            type="number"
            step="1"
            :model-value="String(model.offsetHours ?? '')"
            :invalid="errors.has('offsetHours')"
            @input="model.offsetHours = readCount($event)"
          />
        </UiField>
      <UiField :label="label('每年總時數', 'Hours per year')" label-id="ruleset-year-hours">
        <output class="nl-ruleset-editor__year" aria-labelledby="ruleset-year-hours">{{ yearHoursText }}</output>
      </UiField>
    </div>

    <div class="nl-ruleset-editor__counts">
        <UiField :label="label('每日小時', 'Hours per day')" for="ruleset-hours" :invalid="errors.has('hoursPerDay')">
          <UiInput
            id="ruleset-hours"
            type="number"
            min="1"
            step="1"
            :model-value="String(model.hoursPerDay ?? '')"
            :invalid="errors.has('hoursPerDay')"
            @input="model.hoursPerDay = readCount($event)"
          />
        </UiField>
        <UiField :label="label('每時分鐘', 'Minutes per hour')" for="ruleset-minutes" :invalid="errors.has('minutesPerHour')">
          <UiInput
            id="ruleset-minutes"
            type="number"
            min="1"
            step="1"
            :model-value="String(model.minutesPerHour ?? '')"
            :invalid="errors.has('minutesPerHour')"
            @input="model.minutesPerHour = readCount($event)"
          />
        </UiField>
    </div>

    <section class="nl-ruleset-editor__months" aria-labelledby="ruleset-months-title">
      <h4 id="ruleset-months-title" class="nl-ruleset-editor__title">{{ label('月份', 'Months') }}</h4>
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
          <UiInput
            v-model="month.name"
            type="text"
            :aria-label="label(`第 ${index + 1} 月名稱`, `Month ${index + 1} name`)"
            :invalid="errors.has(`month.name.${index}`)"
          />
          <UiInput
            class="nl-ruleset-editor__days"
            type="number"
            min="1"
            step="1"
            :model-value="String(month.days ?? '')"
            :aria-label="label(`第 ${index + 1} 月天數`, `Month ${index + 1} days`)"
            :invalid="errors.has(`month.days.${index}`)"
            @input="month.days = readCount($event)"
          />
          <UiIconButton icon="arrow-up" :disabled="index === 0" :label="label('上移', 'Move up')" @click="moveMonth(index, -1)" />
          <UiIconButton icon="arrow-down" :disabled="index === model.months.length - 1" :label="label('下移', 'Move down')" @click="moveMonth(index, 1)" />
          <UiIconButton icon="trash" :label="label(`移除第 ${index + 1} 月`, `Remove month ${index + 1}`)" @click="removeMonth(index)" />
        </li>
      </ol>
      <div><UiButton @click="addMonth">{{ label('新增月份', 'Add month') }}</UiButton></div>
    </section>
  </div>
</template>

<style scoped>
.nl-ruleset-editor { display: flex; flex-direction: column; gap: var(--cat-space-3); }
.nl-ruleset-editor__counts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--cat-space-3); }
.nl-ruleset-editor__months { display: flex; flex-direction: column; gap: var(--cat-space-2); }
.nl-ruleset-editor__title { margin: 0; font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); }
.nl-ruleset-editor__list { display: flex; flex-direction: column; gap: var(--cat-space-2); margin: 0; padding: var(--cat-space-1); list-style: none; }
.nl-ruleset-editor__list--error { outline: 1px dashed var(--cat-danger); }
.nl-ruleset-editor__row { display: grid; grid-template-columns: minmax(0, 1fr) 80px repeat(3, auto); align-items: center; gap: var(--cat-space-1); }
.nl-ruleset-editor__days { font-family: var(--cat-font-mono); }
.nl-ruleset-editor__year { display: flex; align-items: center; min-height: var(--cat-control-h); font-family: var(--cat-font-mono); font-variant-numeric: tabular-nums; }
.nl-help { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
</style>
