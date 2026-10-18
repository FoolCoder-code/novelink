<script setup lang="ts">
import type { PickItem } from '@/mention/pickItems'

defineProps<{
  listId: string
  optionId: (index: number) => string
  items: PickItem[]
  active: number
  label: string
  placement: Record<string, string>
}>()
const emit = defineEmits<{ pick: [item: PickItem] }>()
</script>

<template>
  <ul :id="listId" role="listbox" class="mt-picker" :aria-label="label" :style="placement">
    <li
      v-for="(item, i) in items"
      :id="optionId(i)"
      :key="item.key"
      role="option"
      class="mt-option"
      :class="{ 'is-active': i === active }"
      :aria-selected="i === active ? 'true' : 'false'"
      @mousedown.prevent="emit('pick', item)"
    >
      <span>{{ item.label }}</span>
      <small>{{ item.detail }}</small>
    </li>
  </ul>
</template>

<style scoped>
.mt-option {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 8px;
  border-radius: var(--radius-xs);
  color: var(--ink);
  font-size: 13px;
  cursor: pointer;
}
.mt-option small { color: var(--ink-muted); font-size: 12px; }
.mt-option.is-active { background: var(--accent-tint); color: var(--accent-text); }
.mt-option:focus-visible { outline: 2px solid var(--focus-ring); }

@media (prefers-reduced-motion: reduce) {
  .mt-option { transition: none; }
}
</style>
