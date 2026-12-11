<script setup lang="ts">
import { ref } from 'vue'
import MarqueeText from '@/components/MarqueeText.vue'
import EntityShape from '@/components/db/EntityShape.vue'
import { colorVar } from '@/db/entityVisual'

/**
 * An entry or type as a tag: shape, text and colour together. The label is always ink.
 * `plain` drops the shape; `relation` is the dashed, muted form for a link between entries.
 */
withDefaults(defineProps<{ shape?: string; color?: string; text: string; keyText?: string; variant?: 'plain' | 'relation' }>(), {
  shape: 'circle',
  color: 'entity-character',
})

const run = ref(false)
</script>

<template>
  <span
    class="nl-etag"
    :class="variant && `nl-etag--${variant}`"
    :style="{ '--e': colorVar(color) }"
    @mouseenter="run = true"
    @mouseleave="run = false"
    @focusin="run = true"
    @focusout="run = false"
  >
    <span v-if="variant !== 'plain' && variant !== 'relation'" class="nl-etag__plate">
      <EntityShape :shape="shape" :color="color" :size="10" />
    </span>
    <MarqueeText class="nl-etag__text" :run="run">{{ text }}</MarqueeText>
    <span v-if="keyText" class="nl-etag__key">{{ keyText }}</span>
  </span>
</template>

<style scoped>
.nl-etag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  height: 24px;
  padding: 0 8px 0 3px;
  border: 1px solid color-mix(in srgb, var(--e) 30%, var(--border));
  border-radius: 7px;
  background: color-mix(in srgb, var(--e) 7%, var(--surface-2));
  color: var(--ink);
  font-size: 12.5px;
  line-height: 16px;
  transition: border-color var(--dur-snap);
}

.nl-etag:hover {
  border-color: color-mix(in srgb, var(--e) 55%, var(--border));
}

.nl-etag--plain {
  padding-left: 8px;
}

.nl-etag--relation {
  padding-left: 8px;
  border-style: dashed;
  background: transparent;
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
}

.nl-etag__plate {
  display: grid;
  flex: none;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  background: color-mix(in srgb, var(--e) 16%, var(--surface-2));
}

.nl-etag__text {
  max-width: 9em;
}

.nl-etag__key {
  flex: none;
  padding-left: 6px;
  border-left: 1px solid color-mix(in srgb, var(--e) 25%, var(--border));
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
}
</style>
