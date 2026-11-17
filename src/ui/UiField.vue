<script setup lang="ts">
// `for` ties the label to a control by id. Without it, `labelId` makes the label a heading for a group of controls.
defineProps<{ label: string; for?: string; labelId?: string; invalid?: boolean }>()
</script>

<template>
  <div class="ui-field" :data-invalid="invalid ? 'true' : undefined" data-ui="field" data-ui-flow>
    <label v-if="$props.for" class="ui-field__label" :for="$props.for">{{ label }}</label>
    <span v-else :id="labelId" class="ui-field__label">{{ label }}</span>
    <slot />
  </div>
</template>

<style scoped>
.ui-field { display: flex; flex-direction: column; gap: var(--cat-space-1); min-width: 0; }
.ui-field__label { color: var(--cat-sub); font: 500 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.ui-field[data-invalid='true'] .ui-field__label { color: var(--cat-danger); }
</style>
