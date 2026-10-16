<script setup lang="ts">
import { computed, useId } from 'vue'
import { ChevronDown, ChevronUp, X } from 'lucide-vue-next'
import { newChoiceId, type Choice } from '@/db/slots'

const props = withDefaults(
  defineProps<{
    choices: Choice[]
    label?: string
    disabled?: boolean
  }>(),
  { label: '選項 Choices', disabled: false },
)

const emit = defineEmits<{ 'update:choices': [choices: Choice[]] }>()

const uid = useId()

// Duplicate and empty labels are flagged, never blocked.
const messages = computed(() => {
  const counts = new Map<string, number>()
  for (const choice of props.choices) {
    const text = choice.label.trim()
    if (text !== '') counts.set(text, (counts.get(text) ?? 0) + 1)
  }
  return props.choices.map((choice) => {
    const text = choice.label.trim()
    if (text === '') return '請輸入選項名稱'
    return (counts.get(text) ?? 0) > 1 ? '選項名稱重複' : ''
  })
})

const errorId = (index: number) => `${uid}-err-${index}`

function emitChoices(next: Choice[]) {
  if (props.disabled) return
  emit('update:choices', next)
}

function rename(index: number, label: string) {
  emitChoices(props.choices.map((choice, i) => (i === index ? { ...choice, label } : choice)))
}

function move(index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= props.choices.length) return
  const next = [...props.choices]
  ;[next[index], next[target]] = [next[target], next[index]]
  emitChoices(next)
}

function remove(index: number) {
  emitChoices(props.choices.filter((_, i) => i !== index))
}

function add() {
  emitChoices([...props.choices, { id: newChoiceId(), label: '' }])
}
</script>

<template>
  <div class="choices" role="group" :aria-label="label">
    <div v-for="(choice, i) in choices" :key="choice.id" class="choices__row">
      <div class="choices__cell">
        <input
          class="nl-input"
          type="text"
          :value="choice.label"
          :aria-label="`選項 ${i + 1} 名稱 Choice ${i + 1}`"
          :aria-invalid="messages[i] ? true : undefined"
          :aria-describedby="messages[i] ? errorId(i) : undefined"
          :disabled="disabled"
          @input="rename(i, ($event.target as HTMLInputElement).value)"
        />
        <span v-if="messages[i]" :id="errorId(i)" class="choices__error">{{ messages[i] }}</span>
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
        :disabled="disabled || i === choices.length - 1"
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

.choices__error {
  font-size: 12px;
  color: var(--danger);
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
