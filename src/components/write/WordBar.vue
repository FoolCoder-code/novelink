<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import { formatCount } from '@/utils/manuscriptText'

defineProps<{ scene: number; chapter: number; book: number }>()

const label = useLabel()
</script>

<template>
  <footer class="nl-wordbar" :aria-label="label('字數', 'Word count')">
    <span>
      {{ label('本場景', 'Scene') }} <span class="nl-wordbar__num">{{ formatCount(scene) }}</span> {{ label('字', 'words') }}
    </span>
    <span aria-hidden="true">·</span>
    <span>
      {{ label('本章', 'Chapter') }} <span class="nl-wordbar__num">{{ formatCount(chapter) }}</span>
    </span>
    <span aria-hidden="true">·</span>
    <span>
      {{ label('全書', 'Book') }} <span class="nl-wordbar__num">{{ formatCount(book) }}</span>
    </span>
  </footer>
</template>

<style scoped>
.nl-wordbar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 24px;
  border-top: 1px solid var(--border);
  background: var(--surface-0);
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  white-space: nowrap;
}

.nl-wordbar__num {
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}
</style>
