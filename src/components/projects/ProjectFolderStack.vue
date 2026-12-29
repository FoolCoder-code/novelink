<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MarqueeText from '@/components/MarqueeText.vue'
import MissingNote from './MissingNote.vue'
import StatusDot from './StatusDot.vue'
import type { ProjectRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'
import { useDateFormatStore } from '@/stores/dateFormat'
import { formatLastOpened } from '@/utils/formatLastOpened'
import { projectMeta, projectStatus, statusText } from '@/utils/projectInfo'

/**
 * A group's projects as overlapping glass folders. Back folders show only their tab and their numbers;
 * the front folder carries the name, the status and the actions. Click or Enter brings a folder forward.
 */
const props = defineProps<{ projects: ProjectRecord[]; currentId?: string | null }>()

const emit = defineEmits<{
  open: [project: ProjectRecord]
  toggleArchive: [project: ProjectRecord]
  forget: [project: ProjectRecord]
  locate: [project: ProjectRecord]
}>()

const label = useLabel()
const dates = useDateFormatStore()

const STEP = 32
const HEIGHT = 120
// A missing front folder also shows where the project was and what to do, so it is taller.
const HEIGHT_MISSING = 156

// Last item is the front. The first project in the list (the most recent) starts at the front,
// and a changed list order (a new sort, a project just opened) starts over from there.
const order = ref<string[]>([])
watch(
  () => props.projects.map((p) => p.id).join('\u0000'),
  () => {
    order.value = props.projects.map((p) => p.id).reverse()
  },
  { immediate: true },
)

const folders = computed(() => {
  const byId = new Map(props.projects.map((p) => [p.id, p]))
  const list = order.value.map((id) => byId.get(id)!).filter(Boolean)
  return list.map((project, i) => {
    const front = i === list.length - 1
    return { project, front, height: front && project.missing ? HEIGHT_MISSING : HEIGHT, top: i * STEP }
  })
})
const stackHeight = computed(() => {
  const front = folders.value.at(-1)
  return front ? (folders.value.length - 1) * STEP + front.height + 4 : 0
})

function statusOf(p: ProjectRecord) {
  return projectStatus(p, props.currentId === p.id)
}

const hovered = ref<string | null>(null)

function bringForward(id: string) {
  order.value = [...order.value.filter((x) => x !== id), id]
}
</script>

<template>
  <div class="pfs" :style="{ height: `${stackHeight}px` }">
    <div
      v-for="(f, i) in folders"
      :key="f.project.id"
      class="pfs__folder nl-glass nl-glass--folder"
      :class="{ 'pfs__folder--front': f.front, 'pfs__folder--missing': f.project.missing }"
      :style="{ top: `${f.top}px`, height: `${f.height}px`, zIndex: i }"
      :role="f.front ? undefined : 'button'"
      :tabindex="f.front ? undefined : 0"
      :aria-label="f.front ? undefined : f.project.name"
      @click="!f.front && bringForward(f.project.id)"
      @keydown.enter.self="!f.front && bringForward(f.project.id)"
      @mouseenter="hovered = f.project.id"
      @mouseleave="hovered = null"
      @focusin="hovered = f.project.id"
      @focusout="hovered = null"
    >
      <span class="pfs__tab nl-folder-tab" aria-hidden="true">
        <StatusDot :status="statusOf(f.project)" />
        <MarqueeText :run="hovered === f.project.id">{{ f.project.name }}</MarqueeText>
      </span>

      <div class="pfs__row">
        <h3 v-if="f.front" class="pfs__name">
          <StatusDot :status="statusOf(f.project)" />
          <button v-if="!f.project.missing" type="button" class="pc__open pfs__open" @click="emit('open', f.project)">
            {{ f.project.name }}
          </button>
          <span v-else class="pc__name">{{ f.project.name }}</span>
        </h3>
        <span class="pfs__meta">{{ projectMeta(f.project, label) }}</span>
      </div>

      <div v-if="f.front" class="pfs__more">
        <div class="pfs__info" :class="{ 'pfs__info--wide': f.project.missing }">
          <MissingNote v-if="f.project.missing" :path="f.project.path" />
          <span class="pfs__line">{{ statusText(statusOf(f.project), label) }} · {{ formatLastOpened(f.project.lastOpened, dates.format) }}</span>
        </div>
        <div class="pfs__acts">
          <button v-if="f.project.missing" type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="emit('locate', f.project)">{{ label('重新定位', 'Locate') }}</button>
          <button v-else type="button" class="nl-btn nl-btn--secondary nl-btn--sm" :aria-label="label(`開啟 ${f.project.name}`, `Open ${f.project.name}`)" @click="emit('open', f.project)">
            {{ label('開啟專案', 'Open project') }}
          </button>
          <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="emit('toggleArchive', f.project)">
            {{ f.project.archived ? label('還原', 'Restore') : label('封存', 'Archive') }}
          </button>
          <button
            type="button"
            class="nl-btn nl-btn--secondary nl-btn--sm"
            :title="label('從清單移除（不刪除檔案）', 'Remove from list (files kept)')"
            @click="emit('forget', f.project)"
          >
            {{ label('從清單移除', 'Remove from list') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pfs {
  position: relative;
  margin-top: 12px;
}

.pfs__folder {
  position: absolute;
  left: 0;
  right: 0;
  padding: 10px 16px;
  border-radius: 14px;
  /* The folder box behind already blurs the background. A blur per folder, overlapping, drops frames on WebKitGTK. */
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  transition: top 260ms var(--ease-out), transform 160ms;
}

.pfs__folder:not(.pfs__folder--front) {
  cursor: pointer;
  filter: saturate(0.9);
}

.pfs__folder:not(.pfs__folder--front):hover {
  transform: translateY(-4px);
}

.pfs__folder:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.pfs__tab {
  position: absolute;
  top: 0;
  left: 16px;
  max-width: 240px;
  margin: 0;
  padding: 0 10px;
  overflow: hidden;
  font-size: 12px;
  font-weight: 500;
  transition: transform 220ms ease-out, opacity 160ms ease-out;
}

.pfs__tab > .nl-mq {
  flex: 1;
  min-width: 0;
  margin-left: 6px;
}

/* The front folder has nothing over it, so its tab folds back into the top edge. */
.pfs__folder--front .pfs__tab {
  opacity: 0;
  transform: translateY(-25px);
  pointer-events: none;
}

.pfs__row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  height: 28px;
}

.pfs__folder:not(.pfs__folder--front) .pfs__row {
  height: 22px;
  margin-top: -6px;
}

.pfs__folder--front .pfs__row {
  justify-content: space-between;
}

.pfs__name {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin: 0;
  font: 500 20px/28px var(--font-serif);
}

.pfs__open {
  max-width: 100%;
  padding: 0;
  overflow: hidden;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.pfs__open:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.pfs__meta {
  flex: none;
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}

.pfs__more {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 2px;
}

.pfs__info {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.pfs__info--wide { flex: 1 1 100%; }

.pfs__line {
  color: var(--ink-muted);
  font-size: 13px;
}

.pfs__acts {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

@media (prefers-reduced-motion: reduce) {
  .pfs__folder,
  .pfs__tab {
    transition: none;
  }
}
</style>
