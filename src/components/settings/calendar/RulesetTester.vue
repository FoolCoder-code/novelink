<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { validateDatetime, type DateTimeParts, type EffectiveRuleset, type Violation } from '@/api/calendar'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import { violationText } from './text'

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
        <div v-for="part in parts" :key="part.key" class="nl-field nl-ruleset-tester__field">
          <label class="nl-label" :for="`tester-${part.key}`">{{ part.text }}</label>
          <input
            :id="`tester-${part.key}`"
            v-model="raw[part.key]"
            class="nl-input"
            type="text"
            inputmode="numeric"
            :aria-invalid="invalid.has(part.key)"
          />
        </div>
        <button type="submit" class="nl-btn nl-btn--sm nl-btn--secondary">{{ label('檢查', 'Check') }}</button>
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
.nl-ruleset-tester {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.nl-ruleset-tester__form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: end;
  gap: 8px 12px;
}

.nl-ruleset-tester__field {
  width: 100%;
}

.nl-ruleset-tester__form .nl-btn {
  justify-self: start;
}

.nl-ruleset-tester .nl-input[aria-invalid='true'] {
  border-color: var(--danger);
}

.nl-ruleset-tester__valid {
  margin: 0;
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
  color: var(--ink);
}

.nl-ruleset-tester__list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding-left: 18px;
  font-size: 13px;
  line-height: 18px;
  color: var(--danger);
}
</style>
