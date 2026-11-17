<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import UiIcon from './UiIcon.vue'

const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'ghost'
    type?: 'button' | 'submit'
    disabled?: boolean
    loading?: boolean
    /** A route to go to. The button then is a link, with the same look. */
    to?: string
  }>(),
  { variant: 'secondary', type: 'button', disabled: false, loading: false },
)

/** Tells the layout checks what kind of component this is. */
const kind = computed(() => `button:${props.variant}`)
</script>

<template>
  <component
    :is="to ? RouterLink : 'button'"
    :to="to"
    class="ui-btn"
    :class="`ui-btn--${variant}`"
    :type="to ? undefined : type"
    :disabled="to ? undefined : disabled || loading"
    :aria-busy="loading ? 'true' : undefined"
    :data-ui="kind"
  >
    <UiIcon v-if="loading" name="loader" />
    <slot />
  </component>
</template>

<style scoped>
.ui-btn {
  box-sizing: border-box;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--cat-space-2);
  min-height: var(--cat-control-h);
  padding: 0 var(--cat-space-4);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-bg);
  color: var(--cat-ink);
  font: 500 var(--cat-text-md) / 1 var(--cat-font-sans);
  white-space: nowrap;
  cursor: pointer;
}

.ui-btn--primary {
  border-color: var(--cat-primary);
  background: var(--cat-primary);
  color: var(--cat-primary-ink);
}

.ui-btn--ghost {
  border-color: transparent;
  background: transparent;
}

.ui-btn:hover,
.ui-btn.is-hover {
  background: var(--cat-line-soft);
}

.ui-btn--primary:hover,
.ui-btn--primary.is-hover {
  background: var(--cat-primary-hover);
  border-color: var(--cat-primary-hover);
}

.ui-btn:active,
.ui-btn.is-active {
  border-color: var(--cat-sel);
  background: var(--cat-sel);
  color: var(--cat-sel-ink);
}

.ui-btn:focus-visible,
.ui-btn.is-focus {
  outline: 2px solid var(--cat-focus);
  outline-offset: 2px;
}

.ui-btn[aria-invalid='true'] {
  border-style: dashed;
  border-color: var(--cat-danger);
}

.ui-btn:disabled {
  border-color: var(--cat-line);
  background: transparent;
  color: var(--cat-sub);
  cursor: not-allowed;
}

.ui-btn--primary:disabled {
  background: var(--cat-line-soft);
}

.ui-btn[aria-busy='true'] {
  cursor: progress;
}
</style>
