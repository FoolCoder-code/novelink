<script setup lang="ts">
import UiIcon from './UiIcon.vue'

// A place for an image. Images cannot be imported yet, so this shows its name over a dashed frame.
withDefaults(defineProps<{ label: string; width?: number; height?: number; disabled?: boolean }>(), { width: 96, height: 72, disabled: false })
</script>

<template>
  <span
    class="ui-image-box"
    role="img"
    :aria-label="label"
    :aria-disabled="disabled ? 'true' : undefined"
    :style="{ width: `${width}px`, height: `${height}px` }"
    data-ui="image-box"
  >
    <UiIcon name="image" :size="20" />
  </span>
</template>

<style scoped>
.ui-image-box {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  border: 1px dashed var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
}

.ui-image-box[aria-disabled='true'] { border-color: var(--cat-line); color: var(--cat-sub); }
</style>
