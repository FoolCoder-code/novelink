<script setup lang="ts">
import UiIcon from './UiIcon.vue'

// With `removeLabel` the tag carries a small remove button, named by that label.
defineProps<{ removeLabel?: string }>()
defineEmits<{ remove: [] }>()
</script>

<template>
  <span class="ui-tag" data-ui="tag">
    <slot />
    <button v-if="removeLabel" class="ui-tag__remove" type="button" :aria-label="removeLabel" data-ui="tag-remove" @click="$emit('remove')">
      <UiIcon name="close" :size="12" />
    </button>
  </span>
</template>

<style scoped>
.ui-tag {
  display: inline-flex;
  align-items: center;
  gap: var(--cat-space-1);
  box-sizing: border-box;
  max-width: 100%;
  height: 20px;
  padding: 0 var(--cat-space-2);
  overflow: hidden;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  font: 500 var(--cat-text-sm) / 1 var(--cat-font-mono);
  letter-spacing: 0.04em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-tag__remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-inline-end: calc(var(--cat-space-1) * -1);
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.ui-tag__remove:hover { background: var(--cat-line-soft); }
.ui-tag__remove:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 1px; }
</style>
