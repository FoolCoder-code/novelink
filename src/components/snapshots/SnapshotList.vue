<script setup lang="ts">
import { computed } from 'vue'
import type { SnapshotSummary } from '@/api/snapshots'
import { useLabel } from '@/i18n/label'
import { stampsOf } from '@/snapshots/stamp'
import { useDateFormatStore } from '@/stores/dateFormat'

const props = defineProps<{
  /** Newest first. */
  items: SnapshotSummary[]
  selectedId: string | null
}>()

const emit = defineEmits<{ select: [id: string] }>()

const label = useLabel()
const dates = useDateFormatStore()
const stamps = computed(() => stampsOf(props.items, dates.format))

function signed(delta: number): string {
  if (delta > 0) return `+${delta}`
  if (delta < 0) return `−${-delta}`
  return '0'
}
</script>

<template>
  <div class="snap-list">
    <p v-if="!items.length" class="snap-empty">
      <span class="nl-help">{{ label('尚無快照', 'No snapshots yet') }}</span>
    </p>
    <ol v-else class="snap-items" :aria-label="label('快照列表', 'Snapshot list')">
      <li v-for="item in items" :key="item.id">
        <button
          class="snap-item"
          type="button"
          :aria-current="item.id === selectedId ? 'true' : undefined"
          @click="emit('select', item.id)"
        >
          <span class="snap-item__line">
            <time class="snap-item__time" :datetime="new Date(item.createdAt).toISOString()">{{ stamps.get(item.id) }}</time>
            <span v-if="item.merged" class="nl-tag">{{ label('已合併', 'Merged') }}</span>
            <span v-if="item.manual" class="nl-tag">{{ label('手動', 'Manual') }}</span>
          </span>
          <span class="snap-item__meta">
            {{ label('相對上一份', 'vs previous') }} · {{ signed(item.wordCountDelta) }} {{ label('字', 'words') }}
          </span>
        </button>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.snap-list { display: grid; align-content: start; gap: var(--space-3); min-height: 0; }
.snap-empty { margin: 0; }
.snap-items { display: grid; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
.snap-item { display: grid; gap: 4px; width: 100%; padding: var(--space-2) var(--space-3); border: 1px solid transparent; border-radius: var(--radius-md); background: transparent; color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
.snap-item:hover { background: var(--surface-1); }
.snap-item[aria-current="true"] { background: var(--accent-tint); border-color: var(--accent); }
.snap-item[aria-current="true"] .snap-item__time { color: var(--accent-text); }
.snap-item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.snap-item__line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.snap-item__time { font-family: var(--font-mono); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; }
.snap-item__meta { font-size: 12px; line-height: 16px; color: var(--ink-muted); }
</style>
