<script setup lang="ts">
// A box that holds chips and a text entry, the way a tags or multi-select field does.
defineProps<{ invalid?: boolean; disabled?: boolean }>()
</script>

<template>
  <div
    class="ui-field-box"
    :data-invalid="invalid ? 'true' : undefined"
    :aria-disabled="disabled ? 'true' : undefined"
    data-ui="field-box"
    data-ui-flow
  >
    <slot />
  </div>
</template>

<style scoped>
.ui-field-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--cat-space-2);
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  min-height: var(--cat-control-h);
  padding: var(--cat-space-1) var(--cat-space-2);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
}

.ui-field-box:focus-within { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.ui-field-box[data-invalid='true'] { border-color: var(--cat-danger); border-style: dashed; }
/* Not operable here: darkened, like every field that cannot be changed. */
.ui-field-box[aria-disabled='true'] { border-color: var(--cat-line); background: var(--cat-bg); color: var(--cat-sub); }
</style>
