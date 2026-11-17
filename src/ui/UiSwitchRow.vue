<script setup lang="ts">
import UiInfoTip from './UiInfoTip.vue'
import UiSwitch from './UiSwitch.vue'

defineProps<{ id: string; label: string; hint?: string; modelValue: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
</script>

<template>
  <div class="ui-switch-row" data-ui="switch-row">
    <UiInfoTip v-if="hint" :text="hint" />
    <label class="ui-switch-row__label" :for="id">{{ label }}</label>
    <UiSwitch :id="id" :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)" />
  </div>
</template>

<style scoped>
.ui-switch-row { display: flex; align-items: center; gap: var(--cat-space-2); min-width: 0; }
.ui-switch-row__label { flex: 1 1 auto; min-width: 0; cursor: pointer; }
</style>
