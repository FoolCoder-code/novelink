<script setup lang="ts">
import { ref } from 'vue'
import ImagePlaceholder from '@/components/db/ImagePlaceholder.vue'
import type { ProjectRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'
import { formatLastOpened } from '@/utils/formatLastOpened'

const props = withDefaults(
  defineProps<{ project: ProjectRecord; current?: boolean; mode?: 'card' | 'list' }>(),
  { current: false, mode: 'card' },
)

const emit = defineEmits<{
  open: [project: ProjectRecord]
  toggleArchive: [project: ProjectRecord]
  forget: [project: ProjectRecord]
  locate: [project: ProjectRecord]
}>()

const label = useLabel()
const menuOpen = ref(false)

function count(n: number | null): string {
  return n === null ? '—' : n.toLocaleString('en-US')
}

function fromMenu(action: () => void) {
  menuOpen.value = false
  action()
}
</script>

<template>
  <article class="pc" :class="[`pc--${mode}`, { 'pc--missing': project.missing }]">
    <div class="pc__top">
      <ImagePlaceholder v-if="mode === 'card'" class="pc__cover" :label="label('封面', 'Cover')" disabled />
      <span class="pc__tags">
        <span class="nl-tag pc__kind">PROJECT</span>
        <span
          class="pc__dot"
          :class="{ 'pc__dot--open': current }"
          role="img"
          :aria-label="current ? label('目前開啟', 'Open') : label('未開啟', 'Not open')"
          :title="current ? label('目前開啟', 'Open') : label('未開啟', 'Not open')"
        />
        <span v-if="project.missing" class="pc__missing">{{ label('找不到', 'Missing') }}</span>
      </span>
      <div class="pc__more">
        <button
          type="button"
          class="nl-btn nl-btn--ghost nl-btn--xs pc__more-btn"
          :aria-label="label('更多動作', 'More actions')"
          aria-haspopup="menu"
          :aria-expanded="menuOpen"
          @click="menuOpen = !menuOpen"
        >
          ⋯
        </button>
        <div v-if="menuOpen" class="pc__menu" role="menu" @keydown.esc="menuOpen = false">
          <button type="button" role="menuitem" @click="fromMenu(() => emit('toggleArchive', project))">
            {{ project.archived ? label('還原', 'Restore') : label('封存', 'Archive') }}
          </button>
          <button type="button" role="menuitem" @click="fromMenu(() => emit('forget', project))">
            {{ label('從清單移除（不刪除檔案）', 'Remove from list (files kept)') }}
          </button>
        </div>
      </div>
    </div>

    <h3 class="pc__title">
      <button
        v-if="!project.missing"
        type="button"
        class="pc__open"
        @click="emit('open', project)"
      >
        {{ project.name }}
      </button>
      <span v-else class="pc__name">{{ project.name }}</span>
    </h3>
    <p class="pc__meta">
      {{ label(`${count(project.wordCount)} 字 · ${count(project.entryCount)} 條目`, `${count(project.wordCount)} words · ${count(project.entryCount)} entries`) }}
    </p>
    <p class="pc__time">{{ formatLastOpened(project.lastOpened) }}</p>

    <div v-if="project.missing" class="pc__actions">
      <button type="button" class="nl-btn nl-btn--xs nl-btn--secondary" @click="emit('locate', project)">
        {{ label('重新定位', 'Locate') }}
      </button>
      <button type="button" class="nl-btn nl-btn--xs nl-btn--secondary" @click="emit('forget', project)">
        {{ label('從清單移除（不刪除檔案）', 'Remove from list (files kept)') }}
      </button>
    </div>
  </article>
</template>

<style scoped>
.pc {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  min-height: 128px;
  padding: 0 16px 12px;
  background: var(--surface-2);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
}

.pc__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  height: auto;
  min-height: 40px;
}

.pc__cover { position: relative; z-index: 1; }

.pc__tags {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}

.pc__tags .nl-tag {
  display: inline-block;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  line-height: 20px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pc__kind { border-color: var(--accent-text); color: var(--accent-text); }

.pc__dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ink-muted);
}

.pc__dot--open { background: var(--success); }

.pc__missing {
  color: var(--danger);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
}

.pc__more { position: relative; z-index: 1; margin-left: auto; }

.pc__more-btn { width: 24px; padding: 0; font-size: 14px; }

.pc__menu {
  position: absolute;
  right: 0;
  top: 100%;
  z-index: 20;
  display: grid;
  min-width: 200px;
  padding: 4px;
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-popover);
}

.pc__menu button {
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.pc__menu button:hover { background: var(--surface-0); }

.pc__title { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }

.pc__open {
  position: static;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

/* Stretched button: the whole card is the open target. */
.pc__open::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
}

.pc__open:focus-visible { outline: none; }
.pc__open:focus-visible::after { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

.pc__meta { margin: 0; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; }

.pc__time { margin: 0; color: var(--ink-muted); font-size: 12px; line-height: 16px; }

.pc__actions {
  position: relative;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.pc--list {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto auto auto;
  align-items: center;
  gap: 0 16px;
  min-height: 40px;
  padding: 0 12px;
  border-radius: var(--radius-md);
  box-shadow: none;
}

.pc--list .pc__top { display: contents; }
.pc--list .pc__title { order: 1; min-width: 0; font-size: 14px; }
.pc--list .pc__meta { order: 2; }
.pc--list .pc__time { order: 3; }
.pc--list .pc__tags { order: 4; }
.pc--list .pc__more { order: 5; margin-left: 0; }
.pc--list .pc__actions { order: 6; grid-column: 1 / -1; margin: 0 0 8px; }
.pc--list .pc__cover { display: none; }

.pc--missing .pc__title { color: var(--ink-muted); }
</style>
