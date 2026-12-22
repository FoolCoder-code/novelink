<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ArrowLeft } from 'lucide-vue-next'
import { getManuscriptTree } from '@/api/manuscript'
import { createSnapshot, getSnapshot, listSnapshots, restoreSnapshot, type SnapshotSummary } from '@/api/snapshots'
import ViewBar, { type ViewBarOption } from '@/components/db/ViewBar.vue'
import InfoTip from '@/components/InfoTip.vue'
import SnapshotCompare from '@/components/snapshots/SnapshotCompare.vue'
import SnapshotList from '@/components/snapshots/SnapshotList.vue'
import { useMentionResolution } from '@/components/useMentionResolution'
import { useLabel } from '@/i18n/label'
import { useSnapshotSettingsStore } from '@/stores/snapshotSettings'
import { useToastStore } from '@/stores/toast'
import { formatClock } from '@/utils/formatClock'
import { decodeBody } from '@/utils/manuscriptText'

type Pair = [string | null, string | null]

const label = useLabel()
const route = useRoute()
const toast = useToastStore()
const snapshotSettings = useSnapshotSettingsStore()
const listId = useId()

const sceneId = computed(() => String(route.params.sceneId))
const sceneTitle = ref('')
/** Newest first. */
const items = ref<SnapshotSummary[]>([])
/** Older, then newer. A null slot is empty. */
const picked = ref<Pair>([null, null])
const selectedId = ref<string | null>(null)
const selected = computed(() => items.value.find((item) => item.id === selectedId.value) ?? null)
/** Both picked bodies as stored text, or null until they load. */
const compared = ref<{ older: string; newer: string } | null>(null)
const comparedText = ref('')
const mentions = useMentionResolution(comparedText)
const sortOptions = computed<ViewBarOption[]>(() => [{ value: 'newest', label: label('最新在前', 'Newest first') }])

const pad = (n: number) => String(n).padStart(2, '0')
function stampOf(ms: number): string {
  const date = new Date(ms)
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${formatClock(ms)}`
}

function mentionLabel(token: string): string {
  return mentions.value[token]?.displayText || token
}

async function loadTitle() {
  try {
    const tree = await getManuscriptTree()
    sceneTitle.value = tree.find((node) => node.id === sceneId.value)?.title ?? ''
  } catch (error) {
    toast.pushError(error)
  }
}

/** Reloads the list. The newest is selected, or `select` when given. The picks are the newest and the one before it. */
async function load(select?: string) {
  try {
    items.value = await listSnapshots(sceneId.value)
  } catch (error) {
    toast.pushError(error)
    return
  }
  const [newest, previous] = items.value
  selectedId.value = select ?? newest?.id ?? null
  picked.value = newest ? [previous?.id ?? null, newest.id] : [null, null]
}

let compareSeq = 0
watch(picked, async ([older, newer]) => {
  const seq = ++compareSeq
  compared.value = null
  if (!older || !newer) return
  try {
    const [olderBody, newerBody] = await Promise.all([getSnapshot(older), getSnapshot(newer)])
    const olderText = decodeBody(olderBody.body)
    const newerText = decodeBody(newerBody.body)
    if (seq !== compareSeq) return
    if (olderText === null || newerText === null) {
      toast.push(label('無法讀取此快照的內容', 'Could not read this snapshot'))
      return
    }
    comparedText.value = olderText + newerText
    compared.value = { older: olderText, newer: newerText }
  } catch (error) {
    if (seq === compareSeq) toast.pushError(error)
  }
})

async function create() {
  try {
    const id = await createSnapshot(sceneId.value, snapshotSettings.settings)
    await load(id)
  } catch (error) {
    toast.pushError(error)
  }
}

function askRestore() {
  const target = selected.value
  if (!target) return
  const stamp = stampOf(target.createdAt)
  toast.ask(label(`確認還原至 ${stamp}？`, `Restore to ${stamp}?`), {
    confirmLabel: label('確認還原', 'Confirm restore'),
    cancelLabel: label('取消', 'Cancel'),
    onConfirm: () => restore(target.id),
  })
}

async function restore(id: string) {
  try {
    await restoreSnapshot(id, snapshotSettings.settings)
    toast.push(label('已還原此份快照', 'Snapshot restored'), 'success')
    await load()
  } catch (error) {
    toast.pushError(error)
  }
}

function init() {
  void loadTitle()
  void load()
}

onMounted(init)
watch(sceneId, init)
</script>

<template>
  <section class="nl-history" :aria-label="label('版本歷程', 'Version history')">
    <header class="nl-history__head">
      <div class="nl-history__title">
        <RouterLink class="nl-history__back" :to="`/write/${sceneId}`">
          <ArrowLeft :size="14" aria-hidden="true" />
          {{ label('返回場景', 'Back to scene') }}
        </RouterLink>
        <h1 class="nl-history__scene">{{ sceneTitle }}</h1>
      </div>
      <div class="nl-history__actions">
        <InfoTip :trigger-label="label('版本歷程設定', 'Version history settings')">
          <span class="nl-history__tip">
            <span>
              {{ label(`最大合併時間範圍：${snapshotSettings.mergeWindowMinutes} 分鐘`, `Max merge window: ${snapshotSettings.mergeWindowMinutes} min`) }}
            </span>
            <span>
              {{ label(`每個場景保留份數：${snapshotSettings.retention}`, `Snapshots kept per scene: ${snapshotSettings.retention}`) }}
            </span>
            <RouterLink :to="{ path: '/settings/global', query: { tab: 'editor' } }">
              {{ label('在設定中調整', 'Adjust in settings') }}
            </RouterLink>
          </span>
        </InfoTip>
        <button type="button" class="nl-btn nl-btn--primary nl-btn--sm" @click="create">
          {{ label('建立快照', 'New snapshot') }}
        </button>
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" :disabled="!selected" @click="askRestore">
          {{ label('還原此份', 'Restore this one') }}
        </button>
      </div>
    </header>

    <div class="nl-history__body">
      <aside class="nl-glass nl-glass--panel nl-history__list" :aria-labelledby="`${listId}-title`">
        <div class="nl-history__list-head">
          <h2 :id="`${listId}-title`">{{ label('快照', 'Snapshots') }}</h2>
          <span class="nl-tree__count">{{ items.length }}</span>
        </div>
        <ViewBar :sort-options="sortOptions" sort="newest" compact />
        <SnapshotList
          :items="items"
          :picked="picked"
          :selected-id="selectedId"
          @update:picked="picked = $event"
          @select="selectedId = $event"
        />
      </aside>

      <div class="nl-glass nl-glass--over-text nl-history__compare">
        <p v-if="items.length === 1" class="nl-help">
          {{ label('只有一份快照，沒有可比較的內容。', 'Only one snapshot. There is nothing to compare.') }}
        </p>
        <p v-else-if="items.length > 1 && !(picked[0] && picked[1])" class="nl-help">
          {{ label('勾選兩份快照以比較。', 'Pick two snapshots to compare.') }}
        </p>
        <SnapshotCompare
          v-else-if="compared"
          :older="compared.older"
          :newer="compared.newer"
          :older-label="stampOf(items.find((item) => item.id === picked[0])?.createdAt ?? 0)"
          :newer-label="stampOf(items.find((item) => item.id === picked[1])?.createdAt ?? 0)"
          :mention-label="mentionLabel"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.nl-history {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  font-family: var(--font-sans);
  color: var(--ink);
}

.nl-history__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
}

.nl-history__title {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.nl-history__back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-muted);
}

.nl-history__scene {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}

.nl-history__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nl-history__tip {
  display: grid;
  gap: 4px;
}

.nl-history__body {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(240px, 320px) minmax(0, 1fr);
  gap: var(--space-3);
  min-height: 0;
  padding: var(--space-3) var(--space-4);
}

.nl-history__list {
  display: grid;
  align-content: start;
  gap: 12px;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
  border-radius: var(--radius-lg);
}

.nl-history__list-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nl-history__list-head h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.nl-history__compare {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  padding: 16px;
  border-radius: var(--radius-lg);
}

.nl-history .nl-btn:focus-visible,
.nl-history__back:focus-visible,
.nl-history__tip a:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

@media (max-width: 720px) {
  .nl-history__body {
    grid-template-columns: 1fr;
  }
}
</style>
