<script setup lang="ts">
import { Focus, History, Save } from 'lucide-vue-next'
import type { WordCounts } from '@/api/manuscript'
import { useLabel } from '@/i18n/label'
import { effectiveSecondary } from '@/i18n/language'
import { useLanguageStore } from '@/stores/language'
import { formatCount } from '@/utils/manuscriptText'

/** The book's figure is at the foot of the chapter tree. No `scene` where the project writes in chapters. */
/** `manual`: nothing is stored by itself, so unsaved text gets a button. */
defineProps<{ scene?: WordCounts; chapter: WordCounts; saved: boolean; manual?: boolean }>()
const emit = defineEmits<{ focus: []; history: []; save: [] }>()

const label = useLabel()
const language = useLanguageStore()
</script>

<template>
  <div class="nl-wordbar-dock">
  <footer class="nl-glass nl-glass--over-text nl-wordbar" :class="{ 'nl-wordbar--both': effectiveSecondary(language.primary, language.secondary) !== 'off' }" :aria-label="label('字數與工具', 'Word count and tools')">
    <span v-if="scene" class="nl-wordbar__count">
      <span>{{ label('本場景', 'Scene') }}</span>
      <span class="nl-wordbar__num nl-wordbar__num--scene">{{ formatCount(scene.words) }}</span>
      <span>{{ label('字', 'words') }}</span>
      <small class="nl-wordbar__all">
        <span>{{ label('含標點', 'with punctuation') }}</span>
        <span class="nl-wordbar__num">{{ formatCount(scene.all) }}</span>
        <span>{{ label('字', 'words') }}</span>
      </small>
    </span>
    <span v-if="scene" class="nl-wordbar__sep nl-wordbar__chapter" aria-hidden="true" />
    <span class="nl-wordbar__count" :class="{ 'nl-wordbar__chapter': scene }">
      <span>{{ label('本章', 'Chapter') }}</span>
      <span class="nl-wordbar__num" :class="{ 'nl-wordbar__num--scene': !scene }">{{ formatCount(chapter.words) }}</span>
      <span>{{ label('字', 'words') }}</span>
      <small class="nl-wordbar__all">
        <span>{{ label('含標點', 'with punctuation') }}</span>
        <span class="nl-wordbar__num">{{ formatCount(chapter.all) }}</span>
        <span>{{ label('字', 'words') }}</span>
      </small>
    </span>
    <span class="nl-wordbar__sep" aria-hidden="true" />
    <span class="nl-wordbar__saved" :class="{ 'nl-wordbar__saved--no': !saved }">
      <span class="nl-wordbar__mark" aria-hidden="true" />
      <span class="nl-wordbar__word">{{ saved ? label('已儲存', 'Saved') : label('未儲存', 'Unsaved') }}</span>
    </span>
    <span class="nl-wordbar__tools">
      <button v-if="manual && !saved" type="button" class="nl-btn nl-btn--ghost nl-btn--xs" :aria-label="label('儲存', 'Save')" aria-keyshortcuts="Control+S" @click="emit('save')">
        <Save :size="14" aria-hidden="true" /><span class="nl-wordbar__word">{{ label('儲存', 'Save') }}</span>
      </button>
      <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" :aria-label="label('專注', 'Focus')" @click="emit('focus')">
        <Focus :size="14" aria-hidden="true" /><span class="nl-wordbar__word">{{ label('專注', 'Focus') }}</span>
      </button>
      <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" :aria-label="label('版本歷程', 'History')" @click="emit('history')">
        <History :size="14" aria-hidden="true" /><span class="nl-wordbar__word">{{ label('版本歷程', 'History') }}</span>
      </button>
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
  z-index: var(--layer-island);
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
  padding: 4px 8px 4px 16px;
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

/* Label, figure and unit sit one gap apart, the with-punctuation figure too. */
.nl-wordbar__count,
.nl-wordbar__all { display: inline-flex; align-items: baseline; gap: 6px; }
.nl-wordbar__all { font-size: 11px; }

/* The scene being written is the one number that carries the accent. */
.nl-wordbar__num--scene { color: var(--accent-text); }

.nl-wordbar__sep { width: 1px; height: 14px; background: var(--ink-muted); opacity: 0.5; }

/* The same marks as the status bar: the shape tells it too, for when there is no room for the word. */
.nl-wordbar__saved { display: inline-flex; align-items: center; gap: 6px; color: var(--success); }
.nl-wordbar__saved--no { color: var(--warning); }
.nl-wordbar__mark { width: 6px; height: 6px; border-radius: var(--radius-full); background: currentColor; }
.nl-wordbar__saved--no .nl-wordbar__mark { border-radius: 0; clip-path: polygon(50% 0, 100% 100%, 0 100%); }

.nl-wordbar__tools { display: inline-flex; }
.nl-wordbar__tools .nl-btn { gap: 4px; font-family: var(--font-sans); }

/* Each width leaves room for six digits per figure. Labels in two languages need nearly twice the room. */
@container (max-width: 700px) {
  .nl-wordbar__all { display: none; }
}

@container (max-width: 1150px) {
  .nl-wordbar--both .nl-wordbar__all { display: none; }
}

@container (max-width: 480px) {
  .nl-wordbar { gap: 8px; }
  .nl-wordbar__word { display: none; }
}

@container (max-width: 720px) {
  .nl-wordbar--both .nl-wordbar__word { display: none; }
}

@container (max-width: 480px) {
  /* The chapter tree has this figure too. */
  .nl-wordbar--both .nl-wordbar__chapter { display: none; }
}
</style>
