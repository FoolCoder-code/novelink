<script setup lang="ts">
import { ref, watch } from 'vue'
import type { PickItem } from '@/mention/pickItems'

const props = defineProps<{
  listId: string
  optionId: (index: number) => string
  items: PickItem[]
  active: number
  label: string
  placement: Record<string, string>
  /** What the keys do, at the foot of the list. */
  hint?: string
}>()
const emit = defineEmits<{ pick: [item: PickItem] }>()

const root = ref<HTMLElement | null>(null)
watch(
  () => [props.active, props.items],
  () => {
    // Scrolls the list alone. scrollIntoView would move the page too.
    const list = root.value
    const item = list?.querySelector<HTMLElement>('.is-active')
    if (!list || !item) return
    // The hint at the foot covers the last part of the list.
    const bottom = item.offsetTop + item.offsetHeight + (list.querySelector<HTMLElement>('.mt-hint')?.offsetHeight ?? 0)
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
  },
  { flush: 'post' },
)
</script>

<template>
  <ul :id="listId" ref="root" role="listbox" class="nl-glass nl-glass--over-text mt-picker" :aria-label="label" :style="placement">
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
    <li v-if="hint" role="presentation" class="mt-hint">{{ hint }}</li>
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
.mt-hint {
  position: sticky;
  bottom: -4px;
  margin: 4px -4px -4px;
  padding: 4px 12px;
  border-top: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--ink-muted);
  font-size: 12px;
}
.mt-option:focus-visible { outline: 2px solid var(--focus-ring); }

@media (prefers-reduced-motion: reduce) {
  .mt-option { transition: none; }
}
</style>
