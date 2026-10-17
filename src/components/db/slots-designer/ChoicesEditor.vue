<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, ChevronUp, X } from 'lucide-vue-next'
import { newChoiceId, type Choice } from '@/db/slots'
import { useToastStore } from '@/stores/toast'

const props = withDefaults(
  defineProps<{
    choices: Choice[]
    label?: string
    disabled?: boolean
  }>(),
  { label: '選項 Choices', disabled: false },
)

const emit = defineEmits<{ 'update:choices': [choices: Choice[]] }>()

type Problem = 'empty' | 'duplicate'

const PROBLEM_MESSAGES: Record<Problem, string> = {
  empty: '選項名稱不可空白 Option names cannot be empty',
  duplicate: '選項名稱不可重複 Option names must be unique',
}

const toast = useToastStore()

// Edits stay here until the list is valid, so the parent never saves a blank or duplicate name.
const draft = ref<Choice[]>([...props.choices])
watch(
  () => props.choices,
  (next) => {
    draft.value = [...next]
  },
)

function problemsOf(list: Choice[]): (Problem | null)[] {
  const counts = new Map<string, number>()
  for (const choice of list) {
    const text = choice.label.trim()
    if (text !== '') counts.set(text, (counts.get(text) ?? 0) + 1)
  }
  return list.map((choice) => {
    const text = choice.label.trim()
    if (text === '') return 'empty'
    return (counts.get(text) ?? 0) > 1 ? 'duplicate' : null
  })
}

const problems = computed(() => problemsOf(draft.value))

function commit(next: Choice[]) {
  draft.value = next
  if (props.disabled) return
  const first = problemsOf(next).find((problem) => problem !== null)
  if (first) {
    toast.push(PROBLEM_MESSAGES[first])
    return
  }
  emit('update:choices', next)
}

function rename(index: number, label: string) {
  commit(draft.value.map((choice, i) => (i === index ? { ...choice, label } : choice)))
}

function move(index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= draft.value.length) return
  const next = [...draft.value]
  ;[next[index], next[target]] = [next[target], next[index]]
  commit(next)
}

function remove(index: number) {
  commit(draft.value.filter((_, i) => i !== index))
}

function add() {
  commit([...draft.value, { id: newChoiceId(), label: '' }])
}
</script>

<template>
  <div class="choices" role="group" :aria-label="label">
    <div v-for="(choice, i) in draft" :key="choice.id" class="choices__row">
      <div class="choices__cell">
        <input
          class="nl-input"
          type="text"
          :value="choice.label"
          :aria-label="`選項 ${i + 1} 名稱 Choice ${i + 1}`"
          :aria-invalid="problems[i] ? 'true' : undefined"
          :disabled="disabled"
          @input="rename(i, ($event.target as HTMLInputElement).value)"
        />
      </div>
      <button
        type="button"
        class="nl-btn nl-btn--ghost nl-btn--xs"
        aria-label="上移"
        :disabled="disabled || i === 0"
        @click="move(i, -1)"
      >
        <ChevronUp :size="14" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="nl-btn nl-btn--ghost nl-btn--xs"
        aria-label="下移"
        :disabled="disabled || i === draft.length - 1"
        @click="move(i, 1)"
      >
        <ChevronDown :size="14" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="nl-btn nl-btn--ghost nl-btn--xs"
        :aria-label="`移除選項 ${choice.label}`"
        :disabled="disabled"
        @click="remove(i)"
      >
        <X :size="14" aria-hidden="true" />
      </button>
    </div>
    <button type="button" class="nl-pill__add" :disabled="disabled" @click="add">＋ 新增選項</button>
  </div>
</template>

<style scoped>
.choices {
  display: grid;
  gap: 6px;
  justify-items: start;
}

.choices__row {
  display: flex;
  align-items: flex-start;
  gap: 4px;
  width: 100%;
}

.choices__cell {
  display: grid;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.choices__cell .nl-input {
  width: 100%;
}

.choices__cell .nl-input[aria-invalid='true'] {
  border-color: var(--danger);
}

.choices .nl-btn {
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
}

.choices .nl-pill__add:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
</style>
