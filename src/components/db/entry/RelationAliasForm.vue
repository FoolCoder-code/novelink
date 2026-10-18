<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'

const props = defineProps<{ modelValue: string | undefined; invalid: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [text: string]; edit: []; submit: [] }>()

const label = useLabel()
const draft = computed({
  get: () => props.modelValue,
  set: (text: string) => emit('update:modelValue', text),
})
</script>

<template>
  <form class="rt__alias-form" @submit.prevent="emit('submit')">
    <input
      v-model="draft"
      type="text"
      class="nl-input rt__alias-input"
      :aria-label="`${label('對方對此條目的稱呼', 'Their names for this')} ${label('新增關係別名', 'Add alias')}`"
      :placeholder="label('新別名', 'New alias')"
      :aria-invalid="invalid ? 'true' : undefined"
      @input="emit('edit')"
    />
    <button type="submit" class="nl-btn nl-btn--secondary nl-btn--xs">{{ label('新增', 'Add') }}</button>
  </form>
</template>
