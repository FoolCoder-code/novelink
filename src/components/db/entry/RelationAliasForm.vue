<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import UiButton from '@/ui/UiButton.vue'
import UiInput from '@/ui/UiInput.vue'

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
    <UiInput
      v-model="draft"
      type="text"
      class="rt__alias-input"
      :aria-label="`${label('對方對此條目的稱呼', 'Their names for this')} ${label('新增關係別名', 'Add alias')}`"
      :placeholder="label('新別名', 'New alias')"
      :invalid="invalid"
      @input="emit('edit')"
    />
    <UiButton type="submit">{{ label('新增', 'Add') }}</UiButton>
  </form>
</template>
