<script setup lang="ts">
import { ref } from 'vue'
import HoverTip from '@/components/HoverTip.vue'
import MarqueeText from '@/components/MarqueeText.vue'

/**
 * One 32px list row: optional leading mark, the name, and a mono value at the right.
 * `as` picks the element (a link, a button); extra attributes such as `role` and `href` go to it.
 * `selected` sets aria-selected, so give the row a role that supports it; a link marks its page with aria-current instead.
 * The `name` slot takes the place of the name, for a field that renames the row.
 * The `trailing` slot sits after the value, for a marker or a count. `tip` is a HoverTip text.
 */
defineOptions({ inheritAttrs: false })
withDefaults(defineProps<{ name: string; end?: string; selected?: boolean; tip?: string; as?: string }>(), { as: 'div', selected: undefined })

const run = ref(false)
const row = ref<HTMLElement | null>(null)
/** The row itself, inside its tip. For focus and hit tests. */
defineExpose({ row })
</script>

<template>
  <HoverTip :text="tip" v-slot="{ describedBy }">
    <component
      :is="as"
      ref="row"
      v-bind="$attrs"
      class="nl-item"
      :aria-selected="selected === undefined ? undefined : selected"
      :aria-describedby="describedBy"
      :tabindex="($attrs.tabindex as number | undefined) ?? (as === 'div' ? 0 : undefined)"
      @mouseenter="run = true"
      @mouseleave="run = false"
      @focus="run = true"
      @blur="run = false"
    >
      <slot name="leading" />
      <slot name="name"><MarqueeText class="nl-item__name" :run="run">{{ name }}</MarqueeText></slot>
      <span v-if="end" class="nl-item__end">{{ end }}</span>
      <span v-if="$slots.trailing" class="nl-item__trail" :class="{ 'nl-item__trail--solo': !end }"><slot name="trailing" /></span>
    </component>
  </HoverTip>
</template>

<style scoped>
.nl-item {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  height: var(--row-h);
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink);
  font-family: inherit;
  font-size: 13px;
  text-align: start;
  line-height: 20px;
  text-decoration: none;
}

button.nl-item:not(:disabled) {
  cursor: pointer;
}

.nl-item:hover {
  background: var(--surface-1);
}

.nl-item:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
}

.nl-item[aria-selected='true'],
.nl-item[aria-current] {
  border-color: color-mix(in srgb, var(--accent-text) 18%, var(--border));
  background: var(--accent-tint);
  color: var(--accent-text);
}

.nl-item__name {
  flex: 0 1 auto;
  min-width: 0;
}

.nl-item__trail {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding-left: 6px;
}

/* With no value to push right, the trailing part does it. */
.nl-item__trail--solo { margin-left: auto; }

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
