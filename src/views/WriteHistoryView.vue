<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { ArrowLeft, Trash2 } from 'lucide-vue-next'
import { getManuscriptTree } from '@/api/manuscript'
import { createSnapshot, deleteSnapshot, getSnapshot, listSnapshots, restoreSnapshot, type SnapshotSummary } from '@/api/snapshots'
import SegControl from '@/components/db/slots-designer/SegControl.vue'
import ViewBar, { type ViewBarOption } from '@/components/db/ViewBar.vue'
import InfoTip from '@/components/InfoTip.vue'
import SnapshotCompare from '@/components/snapshots/SnapshotCompare.vue'
import SnapshotList from '@/components/snapshots/SnapshotList.vue'
import { useMentionResolution } from '@/components/useMentionResolution'
import ScenePreview from '@/components/write/ScenePreview.vue'
import { useLabel } from '@/i18n/label'
import { stampsOf } from '@/snapshots/stamp'
import { useDateFormatStore } from '@/stores/dateFormat'
import { useConfirmStore } from '@/stores/confirm'
import { useSnapshotSettingsStore } from '@/stores/snapshotSettings'
import { useToastStore } from '@/stores/toast'
import { decodeBody } from '@/utils/manuscriptText'

/** What the selected snapshot is compared with: the one before it, the text as it is now, or another by its id. */
const PREVIOUS = 'previous'
const CURRENT = 'current'

interface Side {
  name: string
  text: string
}

const label = useLabel()
const route = useRoute()
const toast = useToastStore()
const confirm = useConfirmStore()
const snapshotSettings = useSnapshotSettingsStore()
const listId = useId()

const sceneId = computed(() => String(route.params.sceneId))
const sceneTitle = ref('')
const currentText = ref('')
/** Newest first. */
const items = ref<SnapshotSummary[]>([])
/** The one snapshot that the page shows, restores and deletes. */
const selectedId = ref<string | null>(null)
const selected = computed(() => items.value.find((item) => item.id === selectedId.value) ?? null)
const dates = useDateFormatStore()
const stamps = computed(() => stampsOf(items.value, dates.format))
const stampOf = (item: SnapshotSummary) => stamps.value.get(item.id) ?? ''
const selectedStamp = computed(() => (selected.value ? stampOf(selected.value) : ''))
const view = ref<'text' | 'compare'>('text')
const views = computed(() => [
  { value: 'text', label: label('內容', 'Text') },
  { value: 'compare', label: label('比較', 'Compare') },
])
const against = ref(PREVIOUS)
/** The text of the selected snapshot, or null until it loads. */
const text = ref<string | null>(null)
const compared = ref<{ older: Side; newer: Side } | null>(null)
const mentions = useMentionResolution(computed(() => (compared.value ? compared.value.older.text + compared.value.newer.text : '')))
const sortOptions = computed<ViewBarOption[]>(() => [{ value: 'newest', label: label('最新在前', 'Newest first') }])

function mentionLabel(token: string): string {
  return mentions.value[token]?.displayText || token
}

async function loadScene() {
  try {
    const scene = (await getManuscriptTree()).find((node) => node.id === sceneId.value)
    sceneTitle.value = scene?.title ?? ''
    currentText.value = decodeBody(scene?.bodyJson ?? null) ?? ''
  } catch (error) {
    toast.pushError(error)
  }
}

/** Reloads the list and selects `select`, or the newest. */
async function load(select?: string) {
  try {
    items.value = await listSnapshots(sceneId.value)
  } catch (error) {
    toast.pushError(error)
    return
  }
  selectedId.value = (select && items.value.find((item) => item.id === select)?.id) ?? items.value[0]?.id ?? null
}

async function textOf(id: string): Promise<string | null> {
  const body = decodeBody((await getSnapshot(id)).body)
  if (body === null) toast.push(label('無法讀取此快照的內容', 'Could not read this snapshot'))
  return body
}

/** The other side of the comparison, or null when the oldest one has none before it. */
async function otherSide(): Promise<(Side & { at: number }) | null> {
  if (against.value === CURRENT) return { name: label('目前內容', 'Current text'), text: currentText.value, at: Infinity }
  const at = items.value.findIndex((item) => item.id === selectedId.value)
  const other = against.value === PREVIOUS ? items.value[at + 1] : items.value.find((item) => item.id === against.value)
  if (!other) return null
  const body = await textOf(other.id)
  // The list runs from the newest, so a lower index is a later one.
  return body === null ? null : { name: stampOf(other), text: body, at: -items.value.indexOf(other) }
}

let seq = 0
watch([selected, view, against, currentText], async ([item], [before]) => {
  const run = ++seq
  if (item?.id !== before?.id) {
    text.value = null
    if (against.value === item?.id) against.value = PREVIOUS
  }
  compared.value = null
  if (!item) return
  try {
    const own = text.value ?? (await textOf(item.id))
    if (run !== seq) return
    text.value = own
    if (own === null || view.value === 'text') return
    const other = await otherSide()
    if (run !== seq || !other) return
    const mine = { name: stampOf(item), text: own }
    compared.value = other.at > -items.value.indexOf(item) ? { older: mine, newer: other } : { older: other, newer: mine }
  } catch (error) {
    if (run === seq) toast.pushError(error)
  }
})
const oldestSelected = computed(() => items.value.at(-1)?.id === selectedId.value)

async function create() {
  try {
    await load(await createSnapshot(sceneId.value, snapshotSettings.settings))
  } catch (error) {
    toast.pushError(error)
  }
}

async function restore() {
  const target = selected.value
  if (!target) return
  const stamp = stampOf(target)
  const ok = await confirm.ask({
    title: label(`還原到 ${stamp}？`, `Restore ${stamp}?`),
    text: label('場景的文字會換成這一份。目前的文字會留在版本歷程裡，之後可以再還原回來。', 'The scene takes the text of this snapshot. The current text stays in the history, so you can go back to it.'),
    confirmLabel: label('還原', 'Restore'),
    danger: false,
  })
  if (!ok) return
  try {
    await restoreSnapshot(target.id, snapshotSettings.settings)
    toast.push(label(`已還原到 ${stamp}`, `Restored ${stamp}`), 'success')
    await Promise.all([loadScene(), load()])
  } catch (error) {
    toast.pushError(error)
  }
}

async function remove() {
  const target = selected.value
  if (!target) return
  const stamp = stampOf(target)
  const ok = await confirm.ask({
    title: label(`刪除 ${stamp} 的快照？`, `Delete the snapshot of ${stamp}?`),
    text: label('刪除後無法復原。場景目前的文字不受影響。', 'This cannot be undone. The current text of the scene stays as it is.'),
    confirmLabel: label('刪除', 'Delete'),
    danger: true,
  })
  if (!ok) return
  const at = items.value.findIndex((item) => item.id === target.id)
  const next = items.value[at + 1] ?? items.value[at - 1]
  try {
    await deleteSnapshot(target.id)
    toast.push(label(`已刪除 ${stamp} 的快照`, `Deleted the snapshot of ${stamp}`), 'success')
    await load(next?.id)
  } catch (error) {
    toast.pushError(error)
  }
}

function init() {
  void loadScene()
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
            <RouterLink :to="{ path: '/settings/global', query: { tab: 'history' } }">
              {{ label('在設定中調整', 'Adjust in settings') }}
            </RouterLink>
          </span>
        </InfoTip>
        <button type="button" class="nl-btn nl-btn--primary nl-btn--sm" @click="create">
          {{ label('建立快照', 'New snapshot') }}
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
          :selected-id="selectedId"
          @select="selectedId = $event"
        />
      </aside>

      <section class="nl-glass nl-glass--over-text nl-history__pane" :aria-label="label('選取的快照', 'Selected snapshot')">
        <template v-if="selected">
          <header class="nl-history__pane-head">
            <h2 class="nl-history__which">
              {{ selectedStamp }}
              <span v-if="selected.manual" class="nl-tag">{{ label('手動', 'Manual') }}</span>
            </h2>
            <SegControl :label="label('檢視方式', 'View')" :items="views" :model-value="view" @update:model-value="view = $event as typeof view" />
            <label v-if="view === 'compare'" class="nl-history__against">
              <span>{{ label('對照', 'Against') }}</span>
              <select v-model="against" class="nl-input">
                <option :value="PREVIOUS">{{ label('上一份', 'The one before') }}</option>
                <option :value="CURRENT">{{ label('目前內容', 'Current text') }}</option>
                <option v-for="item in items.filter((other) => other.id !== selectedId)" :key="item.id" :value="item.id">{{ stampOf(item) }}</option>
              </select>
            </label>
            <div class="nl-history__pane-actions">
              <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="restore">
                {{ label(`還原到 ${selectedStamp}`, `Restore ${selectedStamp}`) }}
              </button>
              <button
                type="button"
                class="nl-btn nl-btn--ghost nl-btn--sm nl-history__delete"
                :aria-label="label(`刪除 ${selectedStamp} 的快照`, `Delete the snapshot of ${selectedStamp}`)"
                @click="remove"
              >
                <Trash2 :size="14" aria-hidden="true" />
              </button>
            </div>
          </header>
          <div class="nl-history__content">
            <template v-if="view === 'text'">
              <p v-if="text === ''" class="nl-help">{{ label('這一份沒有文字。', 'This snapshot has no text.') }}</p>
              <ScenePreview v-else-if="text !== null" :scene-id="sceneId" :text="text" />
            </template>
            <p v-else-if="against === PREVIOUS && oldestSelected" class="nl-help">
              {{ label('這是最早的一份，前面沒有可以對照的快照。', 'This is the oldest one. No snapshot comes before it.') }}
            </p>
            <SnapshotCompare
              v-else-if="compared"
              :older="compared.older.text"
              :newer="compared.newer.text"
              :older-label="compared.older.name"
              :newer-label="compared.newer.name"
              :mention-label="mentionLabel"
            />
          </div>
        </template>
        <p v-else class="nl-help nl-history__none">
          {{ label('建立快照，或繼續寫作讓它自動留下，之後就能在這裡查看與還原。', 'Create a snapshot, or keep writing and one is kept for you. You can read and restore it here.') }}
        </p>
      </section>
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

.nl-history__pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-radius: var(--radius-lg);
}

.nl-history__pane-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
}

.nl-history__which {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.nl-history__against {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--ink-muted);
}

.nl-history__against .nl-input {
  width: auto;
}

.nl-history__pane-actions {
  display: flex;
  gap: 4px;
  margin-left: auto;
}

.nl-history__delete {
  color: var(--danger);
}

.nl-history__content {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 24px 16px;
}

.nl-history__none {
  margin: auto;
  max-width: 320px;
  text-align: center;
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
