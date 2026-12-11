<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MarqueeText from '@/components/MarqueeText.vue'
import type { ProjectRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'
import { formatLastOpened } from '@/utils/formatLastOpened'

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

const STEP = 32
const TOP = 26
const HEIGHT = 120
const TAB_STEP = 112

// Last item is the front. The first project in the list (the most recent) starts at the front.
const order = ref<string[]>([])
watch(
  () => props.projects.map((p) => p.id),
  (ids) => {
    const kept = order.value.filter((id) => ids.includes(id))
    const added = ids.filter((id) => !kept.includes(id)).reverse()
    order.value = [...added, ...kept]
  },
  { immediate: true },
)

const folders = computed(() => {
  const byId = new Map(props.projects.map((p) => [p.id, p]))
  const list = order.value.map((id) => byId.get(id)!).filter(Boolean)
  let back = 0
  return list.map((project, i) => {
    const front = i === list.length - 1
    return { project, front, top: i * STEP + TOP, left: front ? 0 : back++ * TAB_STEP }
  })
})
const stackHeight = computed(() => (folders.value.length ? (folders.value.length - 1) * STEP + TOP + HEIGHT + 4 : 0))

const hovered = ref<string | null>(null)

function bringForward(id: string) {
  order.value = [...order.value.filter((x) => x !== id), id]
}

function count(n: number | null): string {
  return n === null ? '—' : n.toLocaleString('en-US')
}

function numbers(p: ProjectRecord): string {
  return label(`${count(p.wordCount)} 字 · ${count(p.entryCount)} 條目`, `${count(p.wordCount)} words · ${count(p.entryCount)} entries`)
}

function statusText(p: ProjectRecord): string {
  if (p.missing) return label('找不到', 'Missing')
  return props.currentId === p.id ? label('使用中', 'In use') : label('未開啟', 'Not open')
}
</script>

<template>
  <div class="pfs" :style="{ height: `${stackHeight}px` }">
    <div
      v-for="(f, i) in folders"
      :key="f.project.id"
      class="pfs__folder nl-glass nl-glass--folder"
      :class="{ 'pfs__folder--front': f.front, 'pfs__folder--missing': f.project.missing }"
      :style="{ top: `${f.top}px`, zIndex: i }"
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
      <span class="pfs__tab" :style="{ left: `${f.left}px` }" aria-hidden="true">
        <MarqueeText :run="hovered === f.project.id">{{ f.project.name }}</MarqueeText>
      </span>

      <div class="pfs__row">
        <h3 v-if="f.front" class="pfs__name">
          <button v-if="!f.project.missing" type="button" class="pc__open pfs__open" @click="emit('open', f.project)">
            {{ f.project.name }}
          </button>
          <span v-else class="pc__name">{{ f.project.name }}</span>
        </h3>
        <span class="pfs__meta">{{ numbers(f.project) }}</span>
      </div>

      <div v-if="f.front" class="pfs__more">
        <div class="pfs__info">
          <span class="pfs__line">{{ statusText(f.project) }} · {{ formatLastOpened(f.project.lastOpened) }}</span>
        </div>
        <div class="pfs__acts">
          <template v-if="f.project.missing">
            <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="emit('locate', f.project)">{{ label('重新定位', 'Locate') }}</button>
          </template>
          <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="emit('toggleArchive', f.project)">
            {{ f.project.archived ? label('還原', 'Restore') : label('封存', 'Archive') }}
          </button>
          <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="emit('forget', f.project)">
            {{ label('從清單移除（不刪除檔案）', 'Remove from list (files kept)') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pfs {
  position: relative;
  margin-top: 4px;
}

.pfs__folder {
  position: absolute;
  left: 0;
  right: 0;
  height: 120px;
  padding: 10px 16px;
  border-radius: 0 14px 14px 14px;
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
  top: -24px;
  display: flex;
  align-items: center;
  width: 104px;
  height: 25px;
  padding: 0 10px;
  overflow: hidden;
  border: 1px solid var(--border-strong);
  border-bottom: 0;
  border-radius: 10px 10px 0 0;
  background: color-mix(in srgb, var(--surface-2) 92%, transparent);
  color: var(--ink);
  font-size: 12px;
  font-weight: 500;
  transition: transform 220ms ease-out, opacity 160ms ease-out, left 220ms ease-out;
}

.pfs__tab > * {
  flex: 1;
  min-width: 0;
}

/* The front folder has nothing over it, so its tab folds down into the body. */
.pfs__folder--front .pfs__tab {
  opacity: 0;
  transform: translateY(25px);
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
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
  gap: 16px;
  margin-top: 2px;
}

.pfs__info {
  display: grid;
  gap: 2px;
  min-width: 0;
}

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
