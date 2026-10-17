<script setup lang="ts">
import type { Component } from 'vue'
import { useLabel } from '@/i18n/label'

export interface NavItem {
  id: string
  label: string
  icon: Component
}

defineProps<{
  top: NavItem[]
  bottom: NavItem[]
  current: string
  /** Tints the first top item with the accent, marking a group window. */
  tinted?: boolean
}>()

const emit = defineEmits<{ select: [id: string] }>()
const label = useLabel()
</script>

<template>
  <nav class="nl-rail" :class="{ 'nl-rail--tinted': tinted }" :aria-label="label('導覽', 'Navigation')">
    <template v-for="(group, gi) in [top, bottom]" :key="gi">
      <span v-if="gi === 1" class="nl-rail__sp" />
      <button
        v-for="item in group"
        :key="item.id"
        type="button"
        class="nl-rail__item"
        :aria-label="item.label"
        :title="item.label"
        :aria-current="item.id === current ? 'page' : undefined"
        @click="emit('select', item.id)"
      >
        <component :is="item.icon" aria-hidden="true" />
      </button>
    </template>
  </nav>
</template>

<style scoped>
.nl-rail__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.nl-rail--tinted > .nl-rail__item:first-child { color: var(--accent); }
@media (prefers-reduced-motion: reduce) { .nl-rail__item { transition: none; } }
</style>
