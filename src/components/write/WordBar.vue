<script setup lang="ts">
import type { WordCounts } from '@/api/manuscript'
import { useLabel } from '@/i18n/label'
import { formatCount } from '@/utils/manuscriptText'

defineProps<{ scene: WordCounts; chapter: WordCounts; book: WordCounts }>()

const label = useLabel()
</script>

<template>
  <footer class="nl-wordbar" :aria-label="label('字數', 'Word count')">
    <span>
      {{ label('本場景', 'Scene') }} <span class="nl-wordbar__num">{{ formatCount(scene.words) }}</span> {{ label('字', 'words') }}
      <small class="nl-wordbar__all">{{ label('含標點', 'with punctuation') }} {{ formatCount(scene.all) }}</small>
    </span>
    <span aria-hidden="true">·</span>
    <span>
      {{ label('本章', 'Chapter') }} <span class="nl-wordbar__num">{{ formatCount(chapter.words) }}</span>
      <small class="nl-wordbar__all">{{ label('含標點', 'with punctuation') }} {{ formatCount(chapter.all) }}</small>
    </span>
    <span aria-hidden="true">·</span>
    <span>
      {{ label('全書', 'Book') }} <span class="nl-wordbar__num">{{ formatCount(book.words) }}</span>
      <small class="nl-wordbar__all">{{ label('含標點', 'with punctuation') }} {{ formatCount(book.all) }}</small>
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

.nl-wordbar__all {
  margin-left: 4px;
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}
</style>
