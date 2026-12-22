<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { History, Pencil } from 'lucide-vue-next'
import {
  createManuscriptNode,
  deleteManuscriptNode,
  getManuscriptBookWordCount,
  getManuscriptTree,
  getManuscriptWordCounts,
  moveManuscriptNode,
  renameManuscriptNode,
  type ManuscriptNode,
  type NodeKind,
  type WordCounts,
} from '@/api/manuscript'
import SceneAside from '@/components/write/aside/SceneAside.vue'
import ChapterTree from '@/components/write/ChapterTree.vue'
import FocusView from '@/components/write/FocusView.vue'
import SceneEditor from '@/components/write/SceneEditor.vue'
import ScenePreview from '@/components/write/ScenePreview.vue'
import WordBar from '@/components/write/WordBar.vue'
import { useFocusMode } from '@/components/write/useFocusMode'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { usePageStatusStore } from '@/stores/pageStatus'
import { useToastStore } from '@/stores/toast'
import { deleteNote, usePageReload } from '@/stores/undo'
import { formatCount } from '@/utils/manuscriptText'
import type { TextCounts } from '@/write/wordCount'

const label = useLabel()
const tree = ref<InstanceType<typeof ChapterTree> | null>(null)
const route = useRoute()
const router = useRouter()
const confirm = useConfirmStore()
const dirty = useDirtyStore()
const toast = useToastStore()
const pageStatus = usePageStatusStore()

const nodes = ref<ManuscriptNode[]>([])
const counts = ref<Record<string, number>>({})
const rollups = ref<Record<string, WordCounts>>({})
const bookTotal = ref(0)
const bookRollup = ref<WordCounts>({ words: 0, all: 0 })
/** Live counts of the open scene from the editor. Null until the editor reports them. */
const liveCount = ref<TextCounts | null>(null)
const loaded = ref(false)
const renamingId = ref<string | null>(null)
const EMPTY_COUNTS: WordCounts = { words: 0, all: 0 }
type ViewMode = 'edit' | 'focus' | 'preview'

const sceneId = computed(() => {
  const value = route.params.sceneId
  return typeof value === 'string' ? value : null
})
const byId = computed(() => new Map(nodes.value.map((node) => [node.id, node])))
const scene = computed(() => {
  const node = sceneId.value ? byId.value.get(sceneId.value) : undefined
  return node?.kind === 'scene' ? node : null
})

/** Volume, chapter and scene titles from the root down to the open scene. */
const crumbs = computed(() => {
  const path: ManuscriptNode[] = []
  let current = scene.value
  while (current) {
    path.unshift(current)
    current = current.parentId ? (byId.value.get(current.parentId) ?? null) : null
  }
  return path
})
const chapter = computed(() => crumbs.value.find((node) => node.kind === 'chapter') ?? null)
/** The open scene shows the editor's live count. Other figures come from the rollups. */
const sceneWords = computed<WordCounts>(() => {
  if (liveCount.value) return { words: liveCount.value.withoutPunct, all: liveCount.value.withPunct }
  return (scene.value && rollups.value[scene.value.id]) || EMPTY_COUNTS
})
const chapterWords = computed<WordCounts>(() => (chapter.value && rollups.value[chapter.value.id]) || EMPTY_COUNTS)
const isEmpty = computed(() => loaded.value && nodes.value.length === 0)

const pageEditor = ref<InstanceType<typeof SceneEditor> | null>(null)
const overlay = ref<InstanceType<typeof FocusView> | null>(null)
const { focusing, overlayOpen, pageKey } = useFocusMode({
  page: pageEditor,
  overlay,
  missing: computed(() => loaded.value && scene.value === null),
})

/** One-based position of the chapter among its siblings. */
const chapterOrdinal = computed(() => {
  const current = chapter.value
  if (!current) return 0
  const siblings = nodes.value
    .filter((node) => node.kind === 'chapter' && node.parentId === current.parentId)
    .sort((a, b) => a.sort - b.sort)
  return siblings.findIndex((node) => node.id === current.id) + 1
})

const statusText = computed<string | null>(() => {
  const current = scene.value
  if (!current) return null
  const words = formatCount(sceneWords.value.words)
  const chapterPart = chapter.value ? label(`第 ${chapterOrdinal.value} 章`, `Ch. ${chapterOrdinal.value}`) : null
  const wordsPart = label(`${words} 字`, `${words} words`)
  return [chapterPart, current.title, wordsPart].filter((part) => part !== null).join(' · ')
})

/** The page mode lives in the `mode` query. Absent means edit. */
const mode = computed<ViewMode>(() => {
  const value = route.query.mode
  return value === 'focus' || value === 'preview' ? value : 'edit'
})
const modes = computed<{ id: ViewMode; name: string }[]>(() => [
  { id: 'edit', name: label('編輯', 'Edit') },
  { id: 'focus', name: label('專注', 'Focus') },
  { id: 'preview', name: label('預覽', 'Preview') },
])

/** Leaving edit first writes the pending edit, so the next mode reads the saved text. */
async function setMode(next: ViewMode) {
  if (next === mode.value) return
  if (mode.value === 'edit') await pageEditor.value?.settle()
  const query = { ...route.query }
  if (next === 'edit') delete query.mode
  else query.mode = next
  await router.replace({ query })
}

/** Writes the pending edit first, so the history opens on the text as saved. */
async function openHistory() {
  const id = scene.value?.id
  if (!id) return
  await pageEditor.value?.settle()
  await router.push(`/write/${id}/history`)
}

function defaultTitle(kind: NodeKind): string {
  if (kind === 'volume') return label('未命名卷', 'Untitled volume')
  if (kind === 'chapter') return label('未命名章節', 'Untitled chapter')
  return label('未命名場景', 'Untitled scene')
}

function isWithin(id: string, ancestorId: string): boolean {
  let current: string | null = id
  while (current !== null) {
    if (current === ancestorId) return true
    current = byId.value.get(current)?.parentId ?? null
  }
  return false
}

/** Reloads the tree, the word counts and the book total. */
async function refresh() {
  try {
    const [tree, wordCounts, book] = await Promise.all([
      getManuscriptTree(),
      getManuscriptWordCounts(),
      getManuscriptBookWordCount(),
    ])
    nodes.value = tree
    rollups.value = wordCounts
    counts.value = Object.fromEntries(Object.entries(wordCounts).map(([id, c]) => [id, c.words]))
    bookTotal.value = book.words
    bookRollup.value = book
  } catch (error) {
    toast.pushError(error)
  } finally {
    loaded.value = true
  }
}

// Leaving the open scene for another one asks about unsaved changes first.
// A query-only change (such as `?mode=focus`) keeps the same scene, so it does not ask.
onBeforeRouteUpdate((to, from) => (to.params.sceneId === from.params.sceneId ? true : dirty.confirmDiscard()))

// The editor reports the new scene's count once it has loaded, so the old count must not linger.
watch(sceneId, () => {
  liveCount.value = null
})

watch(
  statusText,
  (text) => {
    if (text === null) pageStatus.clear()
    else pageStatus.setItems([text])
  },
  { immediate: true },
)

onBeforeUnmount(() => pageStatus.clear())

onMounted(() => {
  void refresh()
})

// An undone or redone action may take the open scene away.
usePageReload(async () => {
  await refresh()
  if (sceneId.value !== null && !byId.value.has(sceneId.value)) await router.replace('/write')
})

// Same creation menu as the tree header, so the empty state offers the same options.
function openTreeCreate(event: MouseEvent) {
  tree.value?.openCreateMenu(event.currentTarget as HTMLElement)
}

function openScene(id: string) {
  void router.push({ path: `/write/${id}`, query: route.query })
}

async function create(parentId: string | null, kind: NodeKind) {
  try {
    const node = await createManuscriptNode(parentId, kind, defaultTitle(kind))
    await refresh()
    renamingId.value = node.id
    if (kind === 'scene') openScene(node.id)
  } catch (error) {
    toast.pushError(error)
  }
}

async function rename(id: string, title: string) {
  renamingId.value = null
  try {
    await renameManuscriptNode(id, title)
    await refresh()
  } catch (error) {
    toast.pushError(error)
  }
}

async function remove(id: string) {
  const node = byId.value.get(id)
  if (!node) return
  const ok = await confirm.ask({
    title: label('刪除', 'Delete'),
    text: label(
      `刪除「${node.title}」及其下所有內容？${deleteNote().zh}`,
      `Delete "${node.title}" and everything under it? ${deleteNote().en}`,
    ),
    confirmLabel: label('刪除', 'Delete'),
    danger: true,
  })
  if (!ok) return
  const affectsOpen = sceneId.value !== null && isWithin(sceneId.value, id)
  if (affectsOpen && !(await dirty.confirmDiscard())) return
  try {
    await deleteManuscriptNode(id)
    await refresh()
    if (affectsOpen) await router.replace('/write')
  } catch (error) {
    toast.pushError(error)
  }
}

async function move(id: string, delta: number) {
  const node = byId.value.get(id)
  if (!node) return
  const siblings = nodes.value
    .filter((candidate) => candidate.parentId === node.parentId)
    .sort((a, b) => a.sort - b.sort)
  const index = siblings.findIndex((candidate) => candidate.id === id)
  const target = index + delta
  if (index < 0 || target < 0 || target >= siblings.length) return
  try {
    await moveManuscriptNode(id, node.parentId, target)
    await refresh()
  } catch (error) {
    toast.pushError(error)
  }
}
</script>

<template>
  <Teleport defer to="#shell-sidebar">
    <ChapterTree
      ref="tree"
      :nodes="nodes"
      :counts="counts"
      :total="bookTotal"
      :selected-id="sceneId"
      :renaming-id="renamingId"
      @select="openScene"
      @create="create"
      @start-rename="renamingId = $event"
      @rename="rename"
      @cancel-rename="renamingId = null"
      @remove="remove"
      @move="move"
      @moved="refresh"
    />
  </Teleport>

  <Teleport defer to="#shell-inspector">
    <SceneAside :scene-id="sceneId" />
  </Teleport>

  <FocusView
    v-if="overlayOpen && scene"
    ref="overlay"
    :scene-id="scene.id"
    :title="scene.title"
    :closing="!focusing"
  />

  <section class="nl-write" :inert="focusing" :aria-label="label('寫作', 'Writing')">
    <div v-if="isEmpty" class="nl-write__empty">
      <span class="nl-write__tile" aria-hidden="true"><Pencil /></span>
      <h2 class="nl-write__empty-title">{{ label('從第一個場景開始', 'Start with the first scene') }}</h2>
      <p class="nl-write__empty-text">
        {{
          label(
            '在左側新增章節，或匯入既有的 Markdown／DOCX 稿件。輸入 @ 可以引用設定庫的條目。',
            'Add a chapter on the left, or import an existing Markdown or DOCX manuscript. Type @ to reference a DB entry.',
          )
        }}
      </p>
      <button type="button" class="nl-btn nl-btn--primary" aria-haspopup="menu" @click="openTreeCreate">
        {{ label('新增章節', 'New chapter') }}
      </button>
    </div>

    <template v-else-if="scene">
      <header class="nl-write__head">
        <ol class="nl-write__crumbs" :aria-label="label('目前位置', 'Current location')">
          <li v-for="(crumb, index) in crumbs" :key="crumb.id">
            <span v-if="index > 0" class="nl-write__sep" aria-hidden="true">/</span>
            {{ crumb.title }}
          </li>
        </ol>
        <div class="nl-write__tools">
          <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="openHistory">
            <History :size="14" aria-hidden="true" />
            {{ label('版本歷程', 'History') }}
          </button>
          <div class="nl-seg" role="radiogroup" :aria-label="label('檢視模式', 'View mode')">
            <button
              v-for="option in modes"
              :key="option.id"
              type="button"
              role="radio"
              class="nl-seg__item"
              :aria-checked="mode === option.id ? 'true' : 'false'"
              @click="setMode(option.id)"
            >
              {{ option.name }}
            </button>
          </div>
        </div>
      </header>

      <div class="nl-write__body">
        <ScenePreview v-if="mode === 'preview'" :scene-id="scene.id" :title="scene.title" />
        <SceneEditor
          v-else
          :key="pageKey"
          ref="pageEditor"
          :scene-id="scene.id"
          :title="scene.title"
          @saved="refresh"
          @count="liveCount = $event"
        />
      </div>

      <WordBar :scene="sceneWords" :chapter="chapterWords" :book="bookRollup" />
    </template>

    <p v-else-if="loaded" class="nl-write__hint">
      {{ label('從左側選擇一個場景', 'Pick a scene on the left') }}
    </p>
  </section>
</template>

<style scoped>
.nl-write {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  font-family: var(--font-sans);
  color: var(--ink);
}

.nl-write__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  height: 48px;
  padding: 0 24px;
  border-bottom: 1px solid var(--border);
}

.nl-write__crumbs {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow: hidden;
  font-size: 13px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.nl-write__crumbs li {
  overflow: hidden;
  text-overflow: ellipsis;
}

.nl-write__crumbs li:last-child {
  color: var(--ink);
}

.nl-write__tools {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
}

.nl-write__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 48px 24px 72px;
}

.nl-write__hint {
  margin: auto;
  color: var(--ink-muted);
  font-size: 13px;
}

.nl-write__empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
}

.nl-write__tile {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  margin-bottom: 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-0);
  color: var(--ink-muted);
}

.nl-write__tile svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.nl-write__empty-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}

.nl-write__empty-text {
  max-width: 360px;
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 22px;
  color: var(--ink-muted);
}

.nl-write__sep {
  margin-right: 6px;
  color: var(--ink-disabled);
}

.nl-write .nl-seg__item {
  white-space: nowrap;
}

.nl-write .nl-seg__item:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
