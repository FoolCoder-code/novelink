<script setup lang="ts">
import { nextTick, ref, useId } from 'vue'
import { ChevronDown } from 'lucide-vue-next'

defineProps<{
  /** Field name, shown in the toggle. */
  name: string
  /** Short text of the current value, shown while collapsed. */
  summary: string
  required?: boolean
}>()

const open = ref(false)
const id = useId()
const panel = ref<HTMLElement>()

// The picker opens below the toggle, often past the bottom of the pane: bring it into view.
async function toggle() {
  open.value = !open.value
  if (!open.value) return
  await nextTick()
  panel.value?.scrollIntoView?.({ block: 'nearest' })
}
</script>

<template>
  <div class="dc">
    <button
      type="button"
      class="dc__toggle"
      :aria-expanded="open"
      :aria-controls="`${id}-panel`"
      @click="toggle"
    >
      <span class="dc__name">{{ name }}<span v-if="required" class="dc__req" aria-hidden="true"> *</span></span>
      <span class="dc__summary">{{ summary }}</span>
      <ChevronDown class="dc__chevron" :class="{ 'is-open': open }" aria-hidden="true" />
    </button>
    <div v-if="open" :id="`${id}-panel`" ref="panel" class="dc__panel">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.dc { display: grid; gap: var(--space-2); min-width: 0; }
.dc__toggle {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-width: 0;
  padding: var(--space-1) var(--space-2);
  color: var(--ink);
  background: var(--surface-1);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dc__toggle:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.dc__name { flex: none; }
.dc__req { color: var(--danger); }
.dc__summary { flex: 1; min-width: 0; overflow: hidden; color: var(--ink-muted); text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); font-size: 11px; }
.dc__chevron { flex: none; width: 14px; height: 14px; transition: transform 120ms ease; }
.dc__chevron.is-open { transform: rotate(180deg); }
@media (prefers-reduced-motion: reduce) { .dc__chevron { transition: none; } }
</style>
