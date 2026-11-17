<script setup lang="ts">
import { ref, useId } from 'vue'
import UiIcon from '@/ui/UiIcon.vue'

defineProps<{
  /** Field name, shown in the toggle. */
  name: string
  /** Short text of the current value, shown while collapsed. */
  summary: string
  required?: boolean
}>()

const open = ref(false)
const id = useId()
</script>

<template>
  <div class="dc">
    <button
      type="button"
      class="dc__toggle"
      :aria-expanded="open"
      :aria-controls="`${id}-panel`"
      @click="open = !open"
    >
      <span class="dc__name">{{ name }}<span v-if="required" class="dc__req" aria-hidden="true"> *</span></span>
      <span class="dc__summary">{{ summary }}</span>
      <UiIcon class="dc__chevron" :class="{ 'is-open': open }" name="chevron-down" :size="14" />
    </button>
    <div v-if="open" :id="`${id}-panel`" class="dc__panel">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.dc { display: grid; gap: var(--cat-space-2); min-width: 0; }
.dc__toggle {
  display: flex;
  align-items: center;
  gap: var(--cat-space-2);
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: var(--cat-control-h);
  padding: 0 var(--cat-space-3);
  color: var(--cat-ink);
  background: var(--cat-panel);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  font: 500 var(--cat-text-md) / 1.3 var(--cat-font-sans);
  text-align: left;
  cursor: pointer;
}
.dc__toggle[aria-expanded='true'] { background: var(--cat-sel); color: var(--cat-sel-ink); }
.dc__toggle:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.dc__name { flex: none; }
.dc__req { color: var(--cat-danger); }
.dc__summary { flex: 1; min-width: 0; overflow: hidden; color: var(--cat-sub); text-overflow: ellipsis; white-space: nowrap; font: 400 var(--cat-text-sm) / 1 var(--cat-font-mono); }
.dc__chevron { flex: none; }
.dc__chevron.is-open { transform: rotate(180deg); }
</style>
