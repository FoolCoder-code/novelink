<script setup lang="ts">
import { computed, ref } from 'vue'
import type { SnapshotSummary } from '@/api/snapshots'
import { useLabel } from '@/i18n/label'
import { formatClock } from '@/utils/formatClock'
import UiHelp from '@/ui/UiHelp.vue'
import UiTag from '@/ui/UiTag.vue'

type Pair = [string | null, string | null]

const props = defineProps<{
  /** Newest first. */
  items: SnapshotSummary[]
  /** Ids of the two picks, older then newer. A null slot is empty. */
  picked: Pair
  selectedId: string | null
}>()

const emit = defineEmits<{
  'update:picked': [pair: Pair]
  select: [id: string]
}>()

const label = useLabel()
/** Pick order, used to find the earliest pick when a third is chosen. */
const clicks = ref<string[]>([])

const pad = (n: number) => String(n).padStart(2, '0')

function stampOf(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${formatClock(ms)}`
}

function signed(delta: number): string {
  if (delta > 0) return `+${delta}`
  if (delta < 0) return `−${-delta}`
  return '0'
}

const byId = computed(() => new Map(props.items.map((item) => [item.id, item])))

function toggle(id: string, on: boolean) {
  if (!on) {
    clicks.value = clicks.value.filter((x) => x !== id)
    emit('update:picked', props.picked.map((x) => (x === id ? null : x)) as Pair)
    return
  }
  const picked = props.picked.filter((x): x is string => x !== null)
  const earlier = [...picked.filter((x) => !clicks.value.includes(x)), ...clicks.value.filter((x) => picked.includes(x))]
  const kept = picked.length >= 2 ? earlier.slice(1) : earlier
  const chosen = [...kept, id]
  clicks.value = chosen
  const sorted = [...chosen].sort((x, y) => (byId.value.get(x)?.createdAt ?? 0) - (byId.value.get(y)?.createdAt ?? 0))
  emit('update:picked', [sorted[0] ?? null, sorted[1] ?? null])
}
</script>

<template>
  <div class="snap-list">
    <UiHelp v-if="!items.length" class="snap-empty">{{ label('尚無快照', 'No snapshots yet') }}</UiHelp>
    <ol v-else class="snap-items" :aria-label="label('快照列表', 'Snapshot list')">
      <li
        v-for="item in items"
        :key="item.id"
        class="snap-item"
        :aria-current="item.id === selectedId ? 'true' : undefined"
      >
        <label class="snap-item__pick">
          <input
            type="checkbox"
            :checked="picked.includes(item.id)"
            :aria-label="`${label('比較', 'Compare')} ${stampOf(item.createdAt)}`"
            @change="toggle(item.id, ($event.target as HTMLInputElement).checked)"
          />
        </label>
        <button class="snap-item__select" type="button" @click="emit('select', item.id)">
          <span class="snap-item__line">
            <time class="snap-item__time" :datetime="new Date(item.createdAt).toISOString()">{{ stampOf(item.createdAt) }}</time>
            <UiTag v-if="item.merged">{{ label('已合併', 'Merged') }}</UiTag>
            <UiTag v-if="item.manual">{{ label('手動', 'Manual') }}</UiTag>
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
.snap-list { display: grid; align-content: start; gap: var(--cat-space-3); min-height: 0; }
.snap-empty { margin: 0; }
.snap-items { display: grid; gap: var(--cat-space-1); margin: 0; padding: 0; list-style: none; }
.snap-item { display: flex; align-items: center; gap: var(--cat-space-2); padding: var(--cat-space-2); border: 1px solid transparent; border-radius: var(--cat-radius); }
.snap-item[aria-current="true"] { background: var(--cat-sel); color: var(--cat-sel-ink); border-color: var(--cat-sel-ink); }
.snap-item__pick { display: grid; flex: none; place-items: center; }
.snap-item__pick input { width: 16px; height: 16px; margin: 0; accent-color: var(--cat-ink); cursor: pointer; }
.snap-item__pick input:focus-visible, .snap-item__select:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.snap-item__select { display: grid; flex: 1; gap: var(--cat-space-1); min-width: 0; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.snap-item__line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cat-space-2); }
.snap-item__time { font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-mono); font-variant-numeric: tabular-nums; }
.snap-item__meta { font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-sans); color: var(--cat-sub); }
.snap-item[aria-current="true"] .snap-item__meta { color: inherit; }
</style>
