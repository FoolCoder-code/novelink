<script setup lang="ts">
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'

/** The collapse button at the start of a folder tab. */
defineProps<{ open: boolean; controls?: string }>()
defineEmits<{ toggle: [] }>()
const label = useLabel()
</script>

<template>
  <button
    type="button"
    class="nl-folder-toggle"
    :aria-expanded="open"
    :aria-controls="controls"
    :aria-label="open ? label('收合', 'Collapse') : label('展開', 'Expand')"
    @click="$emit('toggle')"
  >
    <ChevronDown v-if="open" aria-hidden="true" />
    <ChevronRight v-else aria-hidden="true" />
  </button>
</template>

<style scoped>
.nl-folder-toggle {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-muted);
  cursor: pointer;
}

.nl-folder-toggle:hover { color: var(--ink); }
.nl-folder-toggle:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.nl-folder-toggle svg { width: 16px; height: 16px; }
</style>
