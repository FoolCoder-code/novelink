<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import type { KindSuggest } from './useKindSuggest'
import UiInput from '@/ui/UiInput.vue'

const props = defineProps<{
  suggest: KindSuggest
  suggestKey: string
  modelValue: string
  invalid: boolean
  inputClass: string
  inputId?: string
  ariaLabel?: string
}>()
defineEmits<{
  input: [event: Event]
  focus: []
  blur: []
  change: [event: Event]
  keydown: [event: KeyboardEvent]
  pick: [kind: string]
}>()

const label = useLabel()
const options = computed(() => props.suggest.kindOptions(props.suggestKey))
</script>

<template>
  <UiInput
    :id="inputId"
    type="text"
    role="combobox"
    aria-autocomplete="list"
    :class="inputClass"
    :aria-label="ariaLabel"
    :model-value="modelValue"
    :invalid="invalid"
    :aria-expanded="options.length > 0 ? 'true' : 'false'"
    :aria-controls="suggest.kindListId(suggestKey)"
    :aria-activedescendant="suggest.kindActiveId(suggestKey)"
    @input="$emit('input', $event)"
    @focus="$emit('focus')"
    @blur="$emit('blur')"
    @change="$emit('change', $event)"
    @keydown="$emit('keydown', $event)"
  />
  <ul
    v-if="options.length > 0"
    :id="suggest.kindListId(suggestKey)"
    role="listbox"
    :aria-label="label('種類', 'Kind')"
    class="rt__list rt__list--kind"
  >
    <li
      v-for="(kind, i) in options"
      :id="suggest.kindOptionId(suggestKey, i)"
      :key="kind"
      role="option"
      :aria-selected="i === suggest.kindActive.value ? 'true' : 'false'"
      class="rt__option"
      @mousedown.prevent="$emit('pick', kind)"
    >
      {{ kind }}
    </li>
  </ul>
</template>
