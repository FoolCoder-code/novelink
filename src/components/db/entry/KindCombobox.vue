<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useLabel } from '@/i18n/label'
import type { KindSuggest } from './useKindSuggest'
import { useFixedList } from './useFixedList'

const props = defineProps<{
  suggest: KindSuggest
  suggestKey: string
  modelValue: string
  invalid: boolean
  inputClass: string
  inputId?: string
  ariaLabel?: string
  placeholder?: string
  form?: string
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
const input = ref<HTMLElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
const { place } = useFixedList(input, listEl, computed(() => options.value.length > 0))
watch(options, place, { flush: 'post' })
</script>

<template>
  <input
    :id="inputId"
    ref="input"
    type="text"
    role="combobox"
    aria-autocomplete="list"
    :class="inputClass"
    :aria-label="ariaLabel"
    :placeholder="placeholder"
    :form="form"
    :value="modelValue"
    :aria-invalid="invalid ? 'true' : undefined"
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
    ref="listEl"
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
