<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { ArrowLeft, PanelRight, Pencil } from 'lucide-vue-next'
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
import { getProjectGeneral } from '@/api/projectGeneral'
import SceneAside from '@/components/write/aside/SceneAside.vue'
import ChapterTree from '@/components/write/ChapterTree.vue'
import FocusView from '@/components/write/FocusView.vue'
import SceneEditor from '@/components/write/SceneEditor.vue'
import ScenePreview from '@/components/write/ScenePreview.vue'
import WordBar from '@/components/write/WordBar.vue'
import { useMentionResolution } from '@/components/useMentionResolution'
import { useFocusMode } from '@/components/write/useFocusMode'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useLabel } from '@/i18n/label'
import { COUNT_PLACEHOLDERS, countableText } from '@/mention/anchors'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useInspectorStore } from '@/stores/inspector'
import { usePageStatusStore } from '@/stores/pageStatus'
import { useToastStore } from '@/stores/toast'
import { deleteNote, usePageReload } from '@/stores/undo'
import { decodeBody, formatCount } from '@/utils/manuscriptText'
import { countMarks, type TextCounts } from '@/write/wordCount'

const label = useLabel()
const inspector = useInspectorStore()
const asideOpenButton = ref<HTMLButtonElement | null>(null)
const asideBackButton = ref<HTMLButtonElement | null>(null)

/** Where the text and its panel do not both fit, one shows. The focus goes to Back, or back to the caret. */
async function showPane(pane: 'main' | 'inspector') {
  inspector.pane = pane
  await nextTick()
  if (pane === 'inspector') asideBackButton.value?.focus()
  else (document.getElementById('scene-text') ?? asideOpenButton.value)?.focus({ preventScroll: true })
}
// The shell fills the window, so this matches its one-pane query. Once both fit, the text is back.
const narrowQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 948px)') : null
function onNarrowChange(event: { matches: boolean }) {
  if (!event.matches && inspector.pane === 'inspector') void showPane('main')
  else if (event.matches && document.activeElement?.closest('#shell-inspector')) asideOpenButton.value?.focus()
}
narrowQuery?.addEventListener('change', onNarrowChange)
onBeforeUnmount(() => {
  narrowQuery?.removeEventListener('change', onNarrowChange)
  inspector.pane = 'main'
})
const tree = ref<InstanceType<typeof ChapterTree> | null>(null)
const route = useRoute()
const router = useRouter()
const confirm = useConfirmStore()
const dirty = useDirtyStore()
const session = useSessionStore()
const settings = useSettingsStore()
const toast = useToastStore()
const pageStatus = usePageStatusStore()

const nodes = ref<ManuscriptNode[]>([])
const counts = ref<Record<string, number>>({})
const rollups = ref<Record<string, WordCounts>>({})
const bookTotal = ref(0)
/** Live counts of the open scene from the editor. Null until the editor reports them. */
const liveCount = ref<TextCounts | null>(null)
const loaded = ref(false)
const projectScenes = ref(true)
const { simple } = useInterfaceLevel()
const useScenes = computed(() => projectScenes.value && !simple.value)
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

/** The writing page comes back to where the writer was. Kept per project on this machine. */
const lastSceneKey = computed(() => (session.info ? `novelink.lastScene.${session.info.id}` : null))
watch([scene, loaded], () => {
  const key = lastSceneKey.value
  if (!key || !loaded.value) return
  if (scene.value) return localStorage.setItem(key, scene.value.id)
  const last = localStorage.getItem(key)
  if (sceneId.value === null && last && byId.value.get(last)?.kind === 'scene') void router.replace(`/write/${last}`)
})

/** Volume, chapter and scene titles from the root down to the open scene. */
const crumbs = computed(() => {
  const path: ManuscriptNode[] = []
  let current = shown.value
  while (current) {
    path.unshift(current)
    current = current.parentId ? (byId.value.get(current.parentId) ?? null) : null
  }
  return path
})
/** Without scenes, the only scene of a chapter holds the chapter's text and does not show. Keyed by the chapter. */
const hiddenScenes = computed(() => {
  const only = new Map<string, string>()
  if (useScenes.value) return only
  const many = new Set<string>()
  for (const { kind, id, parentId } of nodes.value) {
    if (kind !== 'scene' || parentId === null) continue
    if (only.has(parentId)) many.add(parentId)
    else only.set(parentId, id)
  }
  for (const id of many) only.delete(id)
  return only
})
const treeNodes = computed(() => {
  const hidden = new Set(hiddenScenes.value.values())
  return hidden.size === 0 ? nodes.value : nodes.value.filter((node) => !hidden.has(node.id))
})
/** What the user writes in: the scene, or the chapter that stands for it. */
const shown = computed(() => {
  const parent = scene.value?.parentId
  return parent && hiddenScenes.value.get(parent) === scene.value?.id ? (byId.value.get(parent) ?? null) : scene.value
})
const chapter = computed(() => crumbs.value.find((node) => node.kind === 'chapter') ?? null)
/** The open scene shows the editor's live count. Other figures come from the rollups. */
const sceneWords = computed<WordCounts>(() => {
  if (liveCount.value) {
    const { withoutPunct: words, withPunct, marks } = liveCount.value
    return { words, all: settings.countLetters ? withPunct : words + marks }
  }
  return savedCounts(scene.value)
})
const chapterWords = computed<WordCounts>(() => savedCounts(chapter.value))

/** The saved text of the open chapter's scenes, or of the open scene alone. */
const savedTexts = computed(() => {
  const root = chapter.value ?? scene.value
  if (!root) return new Map<string, string>()
  const scenes = nodes.value.filter((node) => node.kind === 'scene' && isWithin(node.id, root.id))
  return new Map(scenes.map((node) => [node.id, decodeBody(node.bodyJson) ?? '']))
})
const savedMentions = useMentionResolution(computed(() => [...savedTexts.value.values()].join('\n')))
const savedMarks = computed(() => new Map([...savedTexts.value].map(([id, text]) => [id, countMarks(countableText(text, savedMentions.value, COUNT_PLACEHOLDERS))])))

/** The database keeps the count per letter. The one per word is the words and the marks in the text. */
function savedCounts(node: ManuscriptNode | null): WordCounts {
  const kept = (node && rollups.value[node.id]) || EMPTY_COUNTS
  if (!node || settings.countLetters) return kept
  let marks = 0
  for (const [id, count] of savedMarks.value) if (isWithin(id, node.id)) marks += count
  return { words: kept.words, all: kept.words + marks }
}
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
  // An untitled chapter is called by its number, which is not said twice.
  return [chapterPart, shown.value?.title, wordsPart].filter((part, i, parts) => part != null && part !== parts[i - 1]).join(' · ')
})

/** The page mode lives in the `mode` query. Absent means edit. */
const mode = computed<ViewMode>(() => {
  const value = route.query.mode
  return value === 'focus' || value === 'preview' ? value : 'edit'
})
const body = ref<HTMLElement | null>(null)
/** How far down the text the writer was, from 0 to 1. Each mode shows the text in a box of its own. */
let place: number | null = null
watch(mode, (now, was) => {
  const box = was === 'focus' ? overlay.value?.root : body.value
  // A text hidden behind its panel reads 0; its last place is still in bodyShare.
  place = !box ? null : box.clientHeight === 0 ? bodyShare : box.scrollTop / Math.max(1, box.scrollHeight - box.clientHeight)
  if (now === 'focus') inspector.pane = 'main'
})
watch(sceneId, () => {
  place = null
  bodyHidden = false
  inspector.pane = 'main'
})

/** The right panel comes and goes with a save, and the lines break anew: the page stays at the same share of the text. */
let bodyWidth = 0
let bodyShare = 0
/** The share to come back to while the lines are being broken anew. */
let held: number | null = null
function noteScroll() {
  const el = body.value
  if (el && held === null && el.clientWidth > 0 && el.clientWidth === bodyWidth) bodyShare = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)
}
function holdPlace() {
  if (held !== null) return
  held = bodyShare
  // The text box takes its new height at the end of the next frame.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const el = body.value
    if (el) el.scrollTop = held! * (el.scrollHeight - el.clientHeight)
    held = null
  }))
}
/** The text is hidden while only its panel shows; it comes back at the same place. */
let bodyHidden = false
function onBodyResize() {
  const el = body.value
  if (!el || el.clientWidth === bodyWidth) return
  if (el.clientWidth === 0) {
    bodyHidden = true
    bodyWidth = 0
    return
  }
  if (bodyWidth > 0 || bodyHidden) holdPlace()
  bodyHidden = false
  bodyWidth = el.clientWidth
}
watch(() => settings.editorWidth, holdPlace)
const bodyObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onBodyResize)
watch(body, (el) => {
  bodyObserver?.disconnect()
  bodyWidth = 0
  if (el) bodyObserver?.observe(el)
})
onBeforeUnmount(() => bodyObserver?.disconnect())

/** Goes on where the last mode was, once the text of this one is laid out. */
async function restorePlace(box: () => HTMLElement | null | undefined) {
  const share = place
  if (share === null) return
  await nextTick()
  await new Promise(requestAnimationFrame)
  const el = box()
  if (el) el.scrollTop = share * (el.scrollHeight - el.clientHeight)
}
const modes = computed<{ id: ViewMode; name: string }[]>(() => [
  { id: 'edit', name: label('編輯', 'Edit') },
  { id: 'preview', name: label('預覽', 'Preview') },
])

/**
 * The preview and the history show the stored text, so the pending edit is written first. Without autosave
 * the user decides. False means to stay.
 */
async function store(): Promise<boolean> {
  if (settings.autosave === 'off') return dirty.confirmDiscard()
  await pageEditor.value?.settle()
  return true
}

/** Focus mode takes the text over as it is. */
async function setMode(next: ViewMode) {
  if (next === mode.value) return
  if (mode.value === 'edit' && next !== 'focus' && !(await store())) return
  const query = { ...route.query }
  if (next === 'edit') delete query.mode
  else query.mode = next
  await router.replace({ query })
}

/** Writes the pending edit first, so the history opens on the text as saved. */
async function openHistory() {
  const id = scene.value?.id
  if (!id || !(await store())) return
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

/** A project that cannot tell writes in scenes, as every project did before. */
async function readLevels() {
  try {
    projectScenes.value = (await getProjectGeneral()).useScenes !== false
  } catch {
    projectScenes.value = true
  }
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

onMounted(async () => {
  await readLevels()
  await refresh()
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

/** Opens a row of the tree. A chapter that stands for its text gets a scene for it when it has none yet. */
async function openNode(id: string) {
  const node = byId.value.get(id)
  if (useScenes.value || node?.kind !== 'chapter') return openScene(id)
  try {
    openScene(hiddenScenes.value.get(id) ?? (await addText(node)))
  } catch (error) {
    toast.pushError(error)
  }
}

/** The scene has the name of its chapter, for the lists elsewhere that name a scene. */
async function addText(node: ManuscriptNode): Promise<string> {
  const { id } = await createManuscriptNode(node.id, 'scene', node.title)
  await refresh()
  return id
}

async function create(parentId: string | null, kind: NodeKind) {
  try {
    const node = await createManuscriptNode(parentId, kind, defaultTitle(kind))
    await refresh()
    const text = kind === 'chapter' && !useScenes.value ? await addText(node) : null
    renamingId.value = node.id
    if (kind === 'scene') openScene(node.id)
    else if (text !== null) openScene(text)
  } catch (error) {
    toast.pushError(error)
  }
}

async function rename(id: string, title: string) {
  renamingId.value = null
  const text = byId.value.get(hiddenScenes.value.get(id) ?? '')
  try {
    await renameManuscriptNode(id, title)
    if (text && text.title === byId.value.get(id)?.title) await renameManuscriptNode(text.id, title)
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
      :nodes="treeNodes"
      :counts="counts"
      :total="bookTotal"
      :selected-id="shown?.id ?? sceneId"
      :no-scenes="!useScenes"
      :renaming-id="renamingId"
      @select="openNode"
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
    <button
      v-if="!settings.writeAsideHidden"
      ref="asideBackButton"
      type="button"
      class="nl-btn nl-btn--ghost nl-btn--sm nl-write__aside-back"
      @click="showPane('main')"
    >
      <ArrowLeft aria-hidden="true" />
      {{ label('返回', 'Back') }}
    </button>
    <SceneAside v-if="!settings.writeAsideHidden" :scene-id="sceneId" :no-scenes="shown !== scene" />
  </Teleport>

  <FocusView
    v-if="overlayOpen && scene"
    ref="overlay"
    :scene-id="scene.id"
    :title="shown?.title ?? scene.title"
    :closing="!focusing"
    @loaded="restorePlace(() => overlay?.root)"
  />

  <section class="nl-write" :inert="focusing" :aria-label="label('寫作', 'Writing')">
    <div v-if="isEmpty" class="nl-write__empty">
      <span class="nl-write__tile" aria-hidden="true"><Pencil /></span>
      <h2 class="nl-write__empty-title">{{ useScenes ? label('從第一個場景開始', 'Start with the first scene') : label('從第一章開始', 'Start with the first chapter') }}</h2>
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
          <button
            v-if="!settings.writeAsideHidden"
            ref="asideOpenButton"
            type="button"
            class="nl-btn nl-btn--ghost nl-btn--sm nl-write__aside-open"
            :aria-label="label('顯示檢視面板', 'Show the inspector')"
            @click="showPane('inspector')"
          >
            <PanelRight aria-hidden="true" />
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

      <div ref="body" class="nl-write__body" @scroll.passive="noteScroll">
        <ScenePreview v-if="mode === 'preview'" :scene-id="scene.id" :title="shown?.title ?? scene.title" @loaded="restorePlace(() => body)" />
        <SceneEditor
          v-else
          :key="pageKey"
          ref="pageEditor"
          :scene-id="scene.id"
          :title="shown?.title ?? scene.title"
          @loaded="restorePlace(() => body)"
          @saved="refresh"
          @count="liveCount = $event"
        />
      </div>

      <WordBar :scene="shown === scene ? sceneWords : undefined" :chapter="shown === scene ? chapterWords : sceneWords" :saved="!dirty.isDirty" :manual="settings.autosave === 'off'" @save="dirty.saveAll()" @focus="setMode('focus')" @history="openHistory" />
    </template>

    <p v-else-if="loaded" class="nl-write__hint">
      {{ useScenes ? label('從左側選擇一個場景', 'Pick a scene on the left') : label('從左側選擇一章', 'Pick a chapter on the left') }}
    </p>
  </section>
</template>

<style scoped>
.nl-write {
  position: relative;
  container-type: inline-size;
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
  flex-shrink: 0;
  max-width: 100%;
  color: var(--ink);
}

.nl-write__tools {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
}

/* A narrow column gives the breadcrumb a row of its own above the view switch. */
@container (max-width: 560px) {
  .nl-write__head { flex-wrap: wrap; row-gap: 4px; height: auto; min-height: 48px; padding-block: 8px; }
  .nl-write__crumbs { flex: 1 1 100%; }
  .nl-write__tools { margin-left: auto; }
}

.nl-write__aside-open,
.nl-write__aside-back { display: none; }
.nl-write__aside-back { align-self: flex-start; margin: var(--space-3) var(--space-4) 0; }
/* Only while the shell shows one of the text and its panel. */
@container shell (max-width: 948px) {
  .nl-write__aside-open,
  .nl-write__aside-back { display: inline-flex; }
}

.nl-write__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 48px 24px 72px;
  /* The word island covers this much. */
  scroll-padding-bottom: 72px;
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
