<script setup lang="ts">
import { ref } from 'vue'
import HoverTip from '@/components/HoverTip.vue'
import MarqueeText from '@/components/MarqueeText.vue'

/**
 * One 32px list row: optional leading mark, the name, and a mono value at the right.
 * `as` picks the element (a link, a button); extra attributes such as `role` and `href` go to it.
 * `selected` sets aria-selected, so give the row a role that supports it. `tip` is a HoverTip text.
 */
defineOptions({ inheritAttrs: false })
withDefaults(defineProps<{ name: string; end?: string; selected?: boolean; tip?: string; as?: string }>(), { as: 'div', selected: undefined })

const run = ref(false)
</script>

<template>
  <HoverTip :text="tip" v-slot="{ describedBy }">
    <component
      :is="as"
      v-bind="$attrs"
      class="nl-item"
      :aria-selected="selected === undefined ? undefined : selected"
      :aria-describedby="describedBy"
      :tabindex="as === 'div' ? 0 : undefined"
      @mouseenter="run = true"
      @mouseleave="run = false"
      @focus="run = true"
      @blur="run = false"
    >
      <slot name="leading" />
      <MarqueeText class="nl-item__name" :run="run">{{ name }}</MarqueeText>
      <span v-if="end" class="nl-item__end">{{ end }}</span>
    </component>
  </HoverTip>
</template>

<style scoped>
.nl-item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  color: var(--ink);
  font-size: 13px;
  line-height: 20px;
  text-decoration: none;
}

.nl-item:hover {
  background: var(--surface-1);
}

.nl-item:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}

.nl-item[aria-selected='true'] {
  border-color: color-mix(in srgb, var(--accent-text) 18%, var(--border));
  background: var(--accent-tint);
  color: var(--accent-text);
}

.nl-item__name {
  flex: 0 1 auto;
  min-width: 0;
}

/* The value gives way first, so the name keeps its room. */
.nl-item__end {
  flex: 0 1000 auto;
  min-width: 0;
  max-width: 55%;
  margin-left: auto;
  padding-left: 8px;
  overflow: hidden;
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
