<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { validateDatetime, type DateTimeParts, type EffectiveRuleset, type Violation } from '@/api/calendar'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { violationText } from './text'
import UiButton from '@/ui/UiButton.vue'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'

type PartKey = 'year' | 'month' | 'day' | 'hour' | 'minute'

const props = defineProps<{ ruleset: EffectiveRuleset | null }>()

const label = useLabel()
const toast = useToastStore()

const raw = reactive<Record<PartKey, string>>({ year: '', month: '', day: '', hour: '', minute: '' })
const invalid = ref<Set<PartKey>>(new Set())
const result = ref<Violation[] | null>(null)

const parts = computed<{ key: PartKey; text: string }[]>(() => [
  { key: 'year', text: label('年（可為負）', 'Year (may be negative)') },
  { key: 'month', text: label('月', 'Month') },
  { key: 'day', text: label('日', 'Day') },
  { key: 'hour', text: label('時', 'Hour') },
  { key: 'minute', text: label('分', 'Minute') },
])

watch(
  () => props.ruleset?.id,
  () => {
    result.value = null
    invalid.value = new Set()
  },
)

// Empty parts are not checked. A value that is not a whole number is refused before the backend call.
function readParts(): DateTimeParts | null {
  const next: DateTimeParts = {}
  const bad = new Set<PartKey>()
  for (const { key } of parts.value) {
    const text = raw[key].trim()
    if (text === '') next[key] = null
    else if (Number.isInteger(Number(text))) next[key] = Number(text)
    else bad.add(key)
  }
  invalid.value = bad
  return bad.size > 0 ? null : next
}

async function check() {
  const ruleset = props.ruleset
  if (!ruleset) return
  const next = readParts()
  if (!next) {
    result.value = null
    toast.push(label('請輸入整數', 'Enter whole numbers'), 'error')
    return
  }
  try {
    result.value = await validateDatetime(ruleset.id, next)
  } catch (error) {
    toast.pushError(error)
  }
}
</script>

<template>
  <div class="nl-ruleset-tester">
    <p v-if="!ruleset" class="nl-help">{{ label('選取曆法後即可測試日期。', 'Select a ruleset to test a date.') }}</p>

    <template v-else>
      <form class="nl-ruleset-tester__form" @submit.prevent="check">
        <UiField v-for="part in parts" :key="part.key" :label="part.text" :for="`tester-${part.key}`" :invalid="invalid.has(part.key)">
          <UiInput :id="`tester-${part.key}`" v-model="raw[part.key]" type="text" inputmode="numeric" :invalid="invalid.has(part.key)" />
        </UiField>
        <UiButton type="submit">{{ label('檢查', 'Check') }}</UiButton>
      </form>

      <div class="nl-ruleset-tester__result" role="status" aria-live="polite">
        <p v-if="result && result.length === 0" class="nl-ruleset-tester__valid">{{ label('有效', 'Valid') }}</p>
        <ul v-else-if="result" class="nl-ruleset-tester__list">
          <li v-for="(violation, index) in result" :key="index">{{ violationText(violation, label) }}</li>
        </ul>
      </div>
    </template>
  </div>
</template>

<style scoped>
.nl-ruleset-tester { display: flex; flex-direction: column; gap: var(--cat-space-3); }
.nl-ruleset-tester__form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: end; gap: var(--cat-space-2) var(--cat-space-3); }
.nl-ruleset-tester__form > [data-ui='button:secondary'] { justify-self: start; }
.nl-ruleset-tester__valid { margin: 0; font-weight: 700; }
.nl-ruleset-tester__list { display: flex; flex-direction: column; gap: var(--cat-space-1); margin: 0; padding-left: var(--cat-space-4); color: var(--cat-danger); }
.nl-help { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
</style>
