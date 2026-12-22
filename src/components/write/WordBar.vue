<script setup lang="ts">
import type { WordCounts } from '@/api/manuscript'
import { useLabel } from '@/i18n/label'
import { formatCount } from '@/utils/manuscriptText'

defineProps<{ scene: WordCounts; chapter: WordCounts; book: WordCounts }>()

const label = useLabel()
</script>

<template>
  <div class="nl-wordbar-dock">
  <footer class="nl-glass nl-glass--over-text nl-wordbar" :aria-label="label('字數', 'Word count')">
    <span>
      {{ label('本場景', 'Scene') }} <span class="nl-wordbar__num nl-wordbar__num--scene">{{ formatCount(scene.words) }}</span> {{ label('字', 'words') }}
      <small class="nl-wordbar__all">{{ label('含標點', 'with punctuation') }} {{ formatCount(scene.all) }}</small>
    </span>
    <span class="nl-wordbar__sep" aria-hidden="true" />
    <span>
      {{ label('本章', 'Chapter') }} <span class="nl-wordbar__num">{{ formatCount(chapter.words) }}</span>
      <small class="nl-wordbar__all">{{ label('含標點', 'with punctuation') }} {{ formatCount(chapter.all) }}</small>
    </span>
    <span class="nl-wordbar__sep" aria-hidden="true" />
    <span>
      {{ label('全書', 'Book') }} <span class="nl-wordbar__num">{{ formatCount(book.words) }}</span>
      <small class="nl-wordbar__all">{{ label('含標點', 'with punctuation') }} {{ formatCount(book.all) }}</small>
    </span>
  </footer>
  </div>
</template>

<style scoped>
/* A floating island, centred at the foot of the page. It never wraps: a narrow page drops the with-punctuation figures. */
.nl-wordbar-dock {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 12px;
  z-index: 2;
  display: flex;
  justify-content: center;
  container-type: inline-size;
  pointer-events: none;
}

.nl-wordbar {
  pointer-events: auto;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: center;
  gap: 12px;
  box-sizing: border-box;
  white-space: nowrap;
  max-width: 100%;
  padding: 6px 16px;
  border-radius: var(--radius-lg);
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
}

.nl-wordbar__num {
  color: var(--ink);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

/* The scene being written is the one number that carries the accent. */
.nl-wordbar__num--scene { color: var(--accent-text); }

.nl-wordbar__sep { width: 1px; height: 14px; background: var(--ink-muted); opacity: 0.5; }

@container (max-width: 420px) {
  .nl-wordbar__all { display: none; }
}

.nl-wordbar__all {
  margin-left: 4px;
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}
</style>
