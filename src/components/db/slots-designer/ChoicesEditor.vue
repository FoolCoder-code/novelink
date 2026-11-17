<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { newChoiceId, type Choice } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import UiChipButton from '@/ui/UiChipButton.vue'
import UiIcon from '@/ui/UiIcon.vue'
import UiIconButton from '@/ui/UiIconButton.vue'
import UiInput from '@/ui/UiInput.vue'

const props = withDefaults(
  defineProps<{
    choices: Choice[]
    label?: string
    disabled?: boolean
  }>(),
  { disabled: false },
)

const emit = defineEmits<{ 'update:choices': [choices: Choice[]] }>()

type Problem = 'empty' | 'duplicate'

// Named translate, not label, because the `label` prop already uses that name.
const translate = useLabel()

function problemMessage(problem: Problem): string {
  if (problem === 'empty') return translate('選項名稱不可空白', 'Option names cannot be empty')
  return translate('選項名稱不可重複', 'Option names must be unique')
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
    toast.push(problemMessage(first))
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
  <div class="choices" role="group" :aria-label="label ?? translate('選項', 'Choices')">
    <div v-for="(choice, i) in draft" :key="choice.id" class="choices__row">
      <div class="choices__cell">
        <UiInput
          type="text"
          :model-value="choice.label"
          :aria-label="translate(`選項 ${i + 1} 名稱`, `Choice ${i + 1}`)"
          :invalid="!!problems[i]"
          :disabled="disabled"
          @input="rename(i, ($event.target as HTMLInputElement).value)"
        />
      </div>
      <UiIconButton icon="chevron-up" :label="translate('上移', 'Move up')" :disabled="disabled || i === 0" @click="move(i, -1)" />
      <UiIconButton icon="chevron-down" :label="translate('下移', 'Move down')" :disabled="disabled || i === draft.length - 1" @click="move(i, 1)" />
      <UiIconButton icon="close" :label="translate(`移除選項 ${choice.label}`, `Remove choice ${choice.label}`)" :disabled="disabled" @click="remove(i)" />
    </div>
    <UiChipButton :disabled="disabled" @click="add"><UiIcon name="plus" :size="12" />{{ translate('新增選項', 'Add choice') }}</UiChipButton>
  </div>
</template>

<style scoped>
.choices { display: grid; gap: var(--cat-space-2); justify-items: start; }
.choices__row { display: flex; align-items: flex-start; gap: var(--cat-space-1); width: 100%; }
.choices__cell { display: grid; flex: 1; min-width: 0; }
</style>
