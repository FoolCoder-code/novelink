<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ProjectRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'
import { formatLastOpened } from '@/utils/formatLastOpened'
import UiButton from '@/ui/UiButton.vue'
import UiMenu from '@/ui/UiMenu.vue'
import UiMenuItem from '@/ui/UiMenuItem.vue'
import UiStatusMark from '@/ui/UiStatusMark.vue'
import UiTag from '@/ui/UiTag.vue'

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

// The cover placeholder dot doubles as the status dot: missing wins over open.
const status = computed(() => (props.project.missing ? 'missing' : props.current ? 'open' : 'closed'))

function statusText(): string {
  if (status.value === 'missing') return label('找不到', 'Missing')
  return status.value === 'open' ? label('使用中', 'In use') : label('未開啟', 'Not open')
}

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
      <UiStatusMark :state="status" :label="statusText()" />
      <span class="pc__tags"><UiTag class="pc__kind">PROJECT</UiTag></span>
      <UiMenu v-model:open="menuOpen" class="pc__more" :label="label('更多動作', 'More actions')">
        <UiMenuItem @click="fromMenu(() => emit('toggleArchive', project))">
          {{ project.archived ? label('還原', 'Restore') : label('封存', 'Archive') }}
        </UiMenuItem>
        <UiMenuItem @click="fromMenu(() => emit('forget', project))">
          {{ label('從清單移除（不刪除檔案）', 'Remove from list (files kept)') }}
        </UiMenuItem>
      </UiMenu>
    </div>

    <h3 class="pc__title">
      <UiButton v-if="!project.missing" variant="ghost" class="pc__open" @click="emit('open', project)">
        {{ project.name }}
      </UiButton>
      <span v-else class="pc__name">{{ project.name }}</span>
    </h3>
    <p class="pc__meta">
      {{ label(`${count(project.wordCount)} 字 · ${count(project.entryCount)} 條目`, `${count(project.wordCount)} words · ${count(project.entryCount)} entries`) }}
    </p>
    <p class="pc__time">{{ formatLastOpened(project.lastOpened) }}</p>

    <div v-if="project.missing" class="pc__actions">
      <UiButton @click="emit('locate', project)">{{ label('重新定位', 'Locate') }}</UiButton>
      <UiButton @click="emit('forget', project)">{{ label('從清單移除（不刪除檔案）', 'Remove from list (files kept)') }}</UiButton>
    </div>
  </article>
</template>

<style scoped>
.pc {
  display: flex;
  flex-direction: column;
  gap: var(--cat-space-2);
  box-sizing: border-box;
  min-width: 0;
  min-height: 128px;
  padding: var(--cat-space-3) var(--cat-space-4);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
}

.pc--missing { border-style: dashed; }

.pc__top { display: flex; align-items: center; gap: var(--cat-space-2); min-width: 0; }
.pc__tags { display: inline-flex; flex: 1 1 auto; min-width: 0; }
.pc__more { margin-inline-start: auto; }

.pc__title { margin: 0; min-width: 0; font: 700 var(--cat-text-lg) / 1.3 var(--cat-font-sans); }
.pc__open { max-width: 100%; margin-inline-start: calc(var(--cat-space-3) * -1); font-size: var(--cat-text-lg); font-weight: 700; }
.pc__name { overflow-wrap: anywhere; }

.pc__meta,
.pc__time { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }

.pc__actions { display: flex; flex-direction: column; gap: var(--cat-space-2); min-width: 0; }

/* One compact row: mark, name, tag, figures, time, menu. */
.pc--list {
  display: grid;
  grid-template-columns: 12px minmax(0, 2fr) auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 0 var(--cat-space-4);
  min-height: 0;
  padding: var(--cat-space-2) var(--cat-space-3);
}

.pc--list .pc__top { display: contents; }
.pc--list .pc__open { margin-inline-start: 0; font-size: var(--cat-text-md); }
.pc--list .pc__title { font-size: var(--cat-text-md); }
.pc--list .pc__actions { flex-direction: row; grid-column: 1 / -1; }
</style>
