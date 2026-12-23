<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getEntryFirstAppearance, getSceneAppearances, type Appearance } from '@/api/manuscript'
import { listEntrySummaries, type EntrySummary } from '@/api/summary'
import { listDerivedAliases } from '@/api/timeline'
import { listSlots, listTypes, type EffectiveType, type Slot } from '@/api/world'
import { parseOptions, parseValue } from '@/db/slots'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useInspectorPanel } from '@/composables/useInspectorPanel'
import { useLabel } from '@/i18n/label'
import { lastSavedAt } from '@/stores/saveStamp'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import EntryPreviewCard from './EntryPreviewCard.vue'
import SceneAppearances from './SceneAppearances.vue'
import { firstLine, mostMentioned, plainText, type EntryPreview } from './asideModel'

const props = defineProps<{
  sceneId: string | null
  /** The page shows the chapter of this scene, so the panel speaks of the chapter too. */
  noScenes?: boolean
}>()

const label = useLabel()
const router = useRouter()
const toast = useToastStore()
// The panel has a close button of its own, unless it always stays open.
const settings = useSettingsStore()
const { entryPath } = useEntryNavigation()

const rows = ref<Appearance[] | null>(null)
const types = ref<EffectiveType[]>([])
const selectedId = ref<string | null>(null)
const preview = ref<EntryPreview | null>(null)
const previewOpen = ref(true)
useInspectorPanel(
  computed(() => preview.value !== null && previewOpen.value),
  () => (previewOpen.value = false),
)
// Each load takes a number; a response only lands if no newer load started since.
let sceneSeq = 0
let previewSeq = 0

watch(
  () => props.sceneId,
  () => {
    rows.value = null
    selectedId.value = null
    preview.value = null
    previewOpen.value = true
    void load()
  },
  { immediate: true },
)

// Every successful write stamps lastSavedAt, so the list follows saves.
watch(lastSavedAt, () => void load())

async function load() {
  const sceneId = props.sceneId
  const seq = ++sceneSeq
  if (sceneId === null) return
  try {
    const [appearances, typeList] = await Promise.all([getSceneAppearances(sceneId), listTypes()])
    if (seq !== sceneSeq) return
    rows.value = appearances
    types.value = typeList
    if (!appearances.some((row) => row.entryId === selectedId.value)) {
      selectedId.value = mostMentioned(appearances)?.entryId ?? null
    }
    await loadPreview()
  } catch (error) {
    if (seq === sceneSeq) toast.pushError(error)
  }
}

function selectedRow(): Appearance | null {
  return rows.value?.find((row) => row.entryId === selectedId.value) ?? null
}

async function loadPreview() {
  const row = selectedRow()
  const seq = ++previewSeq
  if (row === null) {
    preview.value = null
    return
  }
  try {
    const next = await fetchPreview(row)
    if (seq === previewSeq) preview.value = next
  } catch (error) {
    if (seq === previewSeq) toast.pushError(error)
  }
}

async function fetchPreview(row: Appearance): Promise<EntryPreview> {
  const typeId = row.typeId
  const [summaries, slots, first, aliases] = await Promise.all([
    typeId ? listEntrySummaries(typeId) : Promise.resolve<EntrySummary[]>([]),
    typeId ? listSlots(typeId) : Promise.resolve<Slot[]>([]),
    getEntryFirstAppearance(row.entryId),
    listDerivedAliases(row.entryId),
  ])
  const summary = summaries.find((candidate) => candidate.id === row.entryId)
  const type = types.value.find(({ entryType }) => entryType.id === typeId)?.entryType
  return {
    id: row.entryId,
    typeId,
    name: row.name ?? summary?.name ?? '',
    typeName: type?.name ?? label('未分類', 'Uncategorized'),
    shape: type?.shape ?? 'circle',
    color: type?.color ?? '',
    summary: summaryText(summary, slots),
    firstAppearance: first?.path ?? null,
    mentionCount: summary?.mentionCount ?? null,
    aliases: aliases.flatMap((alias) => alias.values.map((value) => value.text)),
  }
}

// The 簡介 slot, or else the first long-text slot, reduced to its first plain line.
function summaryText(summary: EntrySummary | undefined, slots: Slot[]): string {
  const slot =
    slots.find((candidate) => candidate.kind === 'LONG_TEXT' && candidate.name === '簡介') ??
    slots.find((candidate) => candidate.kind === 'LONG_TEXT')
  const stored = slot ? summary?.listValues.find((value) => value.slotId === slot.id)?.valueJson : undefined
  if (!slot || stored === undefined) return ''
  const value = parseValue('LONG_TEXT', parseOptions('LONG_TEXT', slot.optionsJson), stored)
  return typeof value === 'string' ? firstLine(plainText(value)) : ''
}

function select(entryId: string) {
  selectedId.value = entryId
  previewOpen.value = true
  void loadPreview()
}

function openInDb() {
  const current = preview.value
  if (!current?.typeId) return
  void router.push(entryPath(current.typeId, current.id))
}
</script>

<template>
  <div v-if="props.sceneId" class="nl-aside">
    <EntryPreviewCard
      v-if="preview && previewOpen"
      :preview="preview"
      :no-scenes="noScenes"
      :closable="settings.inspectorPersistent"
      @close="previewOpen = false"
      @open="openInDb"
    />
    <SceneAppearances :no-scenes="noScenes" :rows="rows" :types="types" :selected-id="selectedId" @select="select" />
  </div>
</template>

<style scoped>
.nl-aside {
  display: flex;
  flex-direction: column;
  /* Fills the panel under its close bar. */
  flex: 1 0 auto;
}

.nl-aside > * + * {
  border-top: 1px solid var(--border);
}
</style>
