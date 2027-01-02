<script setup lang="ts">
import { computed, ref } from 'vue'
import { useContextMenu, useMenuPanel } from '@/composables/useContextMenu'
import ImagePlaceholder from '@/components/db/ImagePlaceholder.vue'
import type { ProjectRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'
import { useDateFormatStore } from '@/stores/dateFormat'
import { formatLastOpened } from '@/utils/formatLastOpened'
import { projectMeta, projectStatus, statusText as statusLabel } from '@/utils/projectInfo'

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
const dates = useDateFormatStore()
const menu = useContextMenu()
const panel = ref<HTMLElement>()
const { left, top, onKeydown } = useMenuPanel(panel, {
  anchor: () => menu.state.value?.anchor,
  trigger: () => menu.state.value?.trigger,
  onDismiss: menu.dismiss,
  gap: 4,
  align: 'end',
})
// One list, so a right-click menu can share it later.
const menuItems = computed(() => [
  {
    key: 'archive',
    label: props.project.archived ? label('還原', 'Restore') : label('封存', 'Archive'),
    run: () => emit('toggleArchive', props.project),
  },
  { key: 'forget', label: label('從清單移除（不刪除檔案）', 'Remove from list (files kept)'), run: () => emit('forget', props.project) },
])

// The cover placeholder dot doubles as the status dot.
const status = computed(() => projectStatus(props.project, props.current))
const statusText = () => statusLabel(status.value, label)

function pick(run: () => void) {
  menu.dismiss(true)
  run()
}
</script>

<template>
  <article class="pc" :class="[`pc--${mode}`, { 'pc--missing': project.missing }]">
    <div class="pc__top">
      <ImagePlaceholder
        class="pc__cover"
        :class="`pc__cover--${status}`"
        :label="label('封面', 'Cover')"
        :state-text="statusText()"
        disabled
      />
      <span class="pc__tags">
        <span class="nl-tag pc__kind">PROJECT</span>
      </span>
      <div class="pc__more">
        <button
          type="button"
          class="nl-btn nl-btn--ghost nl-btn--xs pc__more-btn"
          :aria-label="label('更多動作', 'More actions')"
          aria-haspopup="menu"
          :aria-expanded="!!menu.state.value"
          @click="menu.toggle(undefined, $event.currentTarget as HTMLElement)"
        >
          ⋯
        </button>
        <Teleport to="body">
          <div
            v-if="menu.state.value"
            ref="panel"
            class="pc__menu"
            role="menu"
            :aria-label="label('更多動作', 'More actions')"
            :style="{ left: `${left}px`, top: `${top}px` }"
            @keydown="onKeydown"
          >
            <button v-for="item in menuItems" :key="item.key" type="button" role="menuitem" tabindex="-1" @click="pick(item.run)">
              {{ item.label }}
            </button>
          </div>
        </Teleport>
      </div>
    </div>

    <h3 class="pc__title">
      <button
        v-if="!project.missing"
        type="button"
        class="pc__open"
        :title="project.name"
        @click="emit('open', project)"
      >
        {{ project.name }}
      </button>
      <span v-else class="pc__name" :title="project.name">{{ project.name }}</span>
    </h3>
    <div class="pc__facts">
      <p class="pc__meta">
        {{ projectMeta(project, label) }}
      </p>
      <p class="pc__time">{{ formatLastOpened(project.lastOpened, dates.format) }}</p>
    </div>

    <button v-if="!project.missing" type="button" class="nl-btn nl-btn--secondary nl-btn--sm pc__go" :aria-label="label(`開啟 ${project.name}`, `Open ${project.name}`)" @click="emit('open', project)">
      {{ label('開啟', 'Open') }}
    </button>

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
  gap: var(--space-2);
  min-width: 0;
  min-height: 128px;
  padding: var(--space-3) var(--space-4);
  background: var(--surface-2);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
}

.pc__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  min-height: var(--control-xs);
}

/* Collapsed it is a 12px dot. Hover or focus grows it into its own line, so nothing overlaps. */
.pc__cover { position: relative; z-index: 1; width: 12px; height: 12px; --cover-dot: var(--ink-muted); }
.pc__cover :deep(.nl-img-b) { position: relative; display: block; width: 12px; height: 12px; background: var(--cover-dot); }
.pc__cover :deep(.nl-img-in) { width: 100%; height: 100%; }
.pc__cover:hover,
.pc__cover:focus-within { width: 100%; height: 96px; }
.pc__cover:hover :deep(.nl-img-b),
.pc__cover:focus-within :deep(.nl-img-b) { width: 100%; height: 100%; background: var(--surface-0); }

.pc__cover--open { --cover-dot: var(--success); }
.pc__cover--missing { --cover-dot: var(--danger); }

.pc__tags {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--space-1);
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

.pc__more { position: relative; z-index: 1; margin-left: auto; }

.pc__more-btn { width: 24px; padding: 0; font-size: 14px; }

.pc__menu {
  position: fixed;
  z-index: var(--layer-menu);
  display: grid;
  min-width: 200px;
  padding: var(--space-1);
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-popover);
}

.pc__menu button {
  height: 28px;
  padding: 0 var(--space-2);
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
.pc__menu button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }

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

/* Its own box only in a narrow list row. */
.pc__facts { display: contents; }

/* Above the stretched name, so it shows its own hover. */
.pc__go { position: relative; z-index: 1; align-self: flex-start; }

.pc__actions {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: var(--space-2);
  min-width: 0;
}

.pc__actions .nl-btn {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  height: auto;
  padding: var(--space-1) 8px;
  justify-content: flex-start;
  text-align: start;
  white-space: normal;
  overflow-wrap: anywhere;
}

.pc--list {
  display: grid;
  /* The name keeps 9em; long counts wrap instead. */
  grid-template-columns: auto minmax(9em, 1fr) auto auto auto auto auto;
  align-items: center;
  gap: 0 var(--space-4);
  min-height: 40px;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  box-shadow: none;
}

.pc--list .pc__top { display: contents; }
.pc--list .pc__cover,
.pc--list .pc__cover:hover,
.pc--list .pc__cover:focus-within { width: 12px; height: 12px; }
.pc--list .pc__cover :deep(.nl-img-b),
.pc--list .pc__cover:hover :deep(.nl-img-b),
.pc--list .pc__cover:focus-within :deep(.nl-img-b) { width: 12px; height: 12px; background: var(--cover-dot); }
.pc--list .pc__cover :deep(.nl-img-in) { opacity: 0; }
.pc--list .pc__title { order: 1; min-width: 0; font-size: 14px; }
.pc--list .pc__meta { order: 2; }
.pc--list .pc__time { order: 3; }
.pc--list .pc__tags { order: 4; }
.pc--list .pc__go { order: 5; align-self: center; }
.pc--list .pc__more { order: 6; margin-left: 0; }
.pc--list .pc__actions { order: 7; grid-column: 1 / -1; margin: var(--space-2) 0 0; }

.pc--missing .pc__title { color: var(--ink-muted); }

/* Below this width one line leaves the name about ten characters: it takes its own line, the counts and date go under it. */
@container pc-list (max-width: 589px) {
  .pc--list { grid-template-columns: auto minmax(0, 1fr) auto auto auto; }
  .pc--list .pc__cover { grid-column: 1; grid-row: 1 / 3; }
  .pc--list .pc__title { grid-column: 2; grid-row: 1; }
  .pc--list .pc__facts { display: flex; flex-wrap: wrap; gap: 0 var(--space-4); grid-column: 2; grid-row: 2; min-width: 0; }
  .pc--list .pc__tags { grid-column: 3; grid-row: 1 / 3; }
  .pc--list .pc__go { grid-column: 4; grid-row: 1 / 3; }
  .pc--list .pc__more { grid-column: 5; grid-row: 1 / 3; }
  .pc--list .pc__open,
  .pc--list .pc__name { display: block; max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
}
</style>
