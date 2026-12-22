<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import EntityShape from '@/components/db/EntityShape.vue'
import { colorVar } from '@/db/entityVisual'
import {
  getManuscriptBookWordCount,
  getManuscriptLastEdits,
  getManuscriptTree,
  getManuscriptWordCounts,
} from '@/api/manuscript'
import {
  countRelations,
  getOverviewAttention,
  getTypeCounts,
  listEntrySummaries,
  type EntrySummary,
  type OverviewAttention,
} from '@/api/summary'
import { listEvents } from '@/api/timeline'
import { listTypes } from '@/api/world'
import { useLabel } from '@/i18n/label'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { formatAge } from '@/utils/formatAge'

interface TypeStat {
  id: string
  name: string
  color: string
  shape: string
  count: number
}

interface Chapter {
  id: string
  title: string
  wordCount: number
  /** The chapter's first scene, where a click lands. Null for an empty chapter. */
  firstSceneId: string | null
  /** Newest snapshot of any of its scenes, in ms. Null when none was ever edited. */
  editedAt: number | null
}

interface Manuscript {
  words: number
  chapters: Chapter[]
  /** Last scene with words in tree order, or the last scene when none has words. */
  continueScene: { id: string; title: string } | null
}

interface Overview {
  types: TypeStat[]
  entries: EntrySummary[]
  relations: number
  events: number
  attention: OverviewAttention
  /** Null in a group window, where the manuscript does not apply. */
  manuscript: Manuscript | null
}

const RECENT_LIMIT = 5

const label = useLabel()
const router = useRouter()
const session = useSessionStore()
const toast = useToastStore()

const isGroup = computed(() => session.kind === 'group')
const loading = ref(true)
const overview = ref<Overview | null>(null)
const now = ref(Date.now())

const entryTotal = computed(() => overview.value?.types.reduce((sum, type) => sum + type.count, 0) ?? 0)
const typesInUse = computed(() => overview.value?.types.filter((type) => type.count > 0).length ?? 0)
const isolatedCount = computed(() => overview.value?.attention.isolatedEntries.length ?? 0)
const typeById = computed(() => new Map(overview.value?.types.map((type) => [type.id, type]) ?? []))
const continueScene = computed(() => overview.value?.manuscript?.continueScene ?? null)
const recent = computed(() =>
  [...(overview.value?.entries ?? [])]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, RECENT_LIMIT),
)
/** Edited chapters, newest first, then the rest in book order. */
const chapters = computed(() =>
  [...(overview.value?.manuscript?.chapters ?? [])]
    .sort((a, b) => (b.editedAt ?? 0) - (a.editedAt ?? 0))
    .slice(0, RECENT_LIMIT),
)
const averageRelations = computed(() => {
  const entries = entryTotal.value
  return entries === 0 ? '0.0' : ((overview.value?.relations ?? 0) / entries).toFixed(1)
})

const attentionGroups = computed(() => {
  const attention = overview.value?.attention
  return [
    {
      key: 'isolated',
      title: label('孤立條目（沒有任何關係）', 'Entries with no relations'),
      list: attention?.isolatedEntries ?? [],
    },
    {
      key: 'unplaced',
      title: label('未出現在任何事件的角色', 'Characters in no event'),
      list: attention?.charactersOutsideEvents ?? [],
    },
  ]
})

function formatCount(value: number): string {
  return value.toLocaleString('en-US')
}

function subtitle(): string {
  return isGroup.value ? label('群組', 'Group') : label('專案', 'Project')
}

function openSettings() {
  void router.push(isGroup.value ? '/group/settings' : '/settings/project')
}

function openChapter(chapter: Chapter) {
  void router.push(chapter.firstSceneId ? `/write/${chapter.firstSceneId}` : '/write')
}

function openEntry(entry: EntrySummary) {
  void router.push(`/db/${entry.typeId}/${entry.id}`)
}

function continueWriting() {
  if (continueScene.value) void router.push(`/write/${continueScene.value.id}`)
}

async function loadManuscript(): Promise<Manuscript> {
  const [book, tree, wordCounts, lastEdits] = await Promise.all([
    getManuscriptBookWordCount(),
    getManuscriptTree(),
    getManuscriptWordCounts(),
    getManuscriptLastEdits(),
  ])
  const chapters = tree
    .filter((node) => node.kind === 'chapter')
    .map((node): Chapter => {
      const scenes = tree.filter((child) => child.parentId === node.id && child.kind === 'scene').sort((a, b) => a.sort - b.sort)
      const edits = scenes.map((scene) => lastEdits[scene.id]).filter((time): time is number => time !== undefined)
      return {
        id: node.id,
        title: node.title,
        wordCount: wordCounts[node.id]?.words ?? node.wordCount,
        firstSceneId: scenes[0]?.id ?? null,
        editedAt: edits.length ? Math.max(...edits) : null,
      }
    })
  const scenes = tree.filter((node) => node.kind === 'scene')
  const scene = scenes.filter((node) => wordCounts[node.id]?.words || node.wordCount > 0).at(-1) ?? scenes.at(-1)
  return {
    words: book.words,
    chapters,
    continueScene: scene ? { id: scene.id, title: scene.title } : null,
  }
}

async function load() {
  loading.value = true
  try {
    const [types, counts, entries, events, relations, attention, manuscript] = await Promise.all([
      listTypes(),
      getTypeCounts(),
      listEntrySummaries(null),
      listEvents(null),
      countRelations(),
      getOverviewAttention(),
      isGroup.value ? Promise.resolve(null) : loadManuscript(),
    ])
    const countByType = new Map(counts.map((count) => [count.typeId, count.count]))
    now.value = Date.now()
    overview.value = {
      types: types.map(({ entryType }) => ({
        id: entryType.id,
        name: entryType.name,
        color: entryType.color,
        shape: entryType.shape,
        count: countByType.get(entryType.id) ?? 0,
      })),
      entries,
      relations,
      events: events.length,
      attention,
      manuscript,
    }
  } catch (error) {
    overview.value = null
    toast.pushError(error)
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="overview" :aria-busy="loading">
    <header class="head">
      <span class="dot" aria-hidden="true" />
      <div>
        <h1>{{ session.info?.name ?? label('概覽', 'Overview') }}</h1>
        <p class="caption">{{ subtitle() }}</p>
      </div>
      <div class="actions">
        <button type="button" class="nl-btn nl-btn--secondary" @click="openSettings">
          {{ isGroup ? label('群組設定', 'Group settings') : label('專案設定', 'Project settings') }}
        </button>
        <button
          v-if="continueScene"
          type="button"
          class="nl-btn nl-btn--primary"
          @click="continueWriting"
        >
          {{ label('繼續寫作', 'Continue writing') }} {{ continueScene.title }}
        </button>
      </div>
    </header>

    <p v-if="loading" class="caption">{{ label('載入中…', 'Loading…') }}</p>

    <template v-else-if="overview">
      <ul class="tiles">
        <li v-if="overview.manuscript" class="nl-glass nl-glass--panel tile">
          <span class="caption">{{ label('全書字數', 'Words') }}</span>
          <strong class="num">{{ formatCount(overview.manuscript.words) }}</strong>
        </li>
        <li class="nl-glass nl-glass--panel tile">
          <span class="caption">{{ label('條目', 'Entries') }}</span>
          <strong class="num">{{ formatCount(entryTotal) }}</strong>
          <span class="caption">{{ label(`${typesInUse} 類型 · 孤立 ${isolatedCount}`, `${typesInUse} types · ${isolatedCount} isolated`) }}</span>
        </li>
        <li class="nl-glass nl-glass--panel tile">
          <span class="caption">{{ label('關係', 'Relations') }}</span>
          <strong class="num">{{ formatCount(overview.relations) }}</strong>
          <span class="caption">{{ label('平均每條目', 'Per entry') }} {{ averageRelations }}</span>
        </li>
        <li class="nl-glass nl-glass--panel tile">
          <span class="caption">{{ label('事件', 'Events') }}</span>
          <strong class="num">{{ formatCount(overview.events) }}</strong>
        </li>
      </ul>

      <p v-if="entryTotal === 0" class="caption">
        {{ label('尚無條目。建立條目後，數量會顯示在這裡。', 'No entries yet. Counts appear here once you add entries.') }}
      </p>

      <section class="nl-glass nl-glass--panel card" aria-labelledby="overview-types">
        <h2 id="overview-types">{{ label('條目分佈', 'Entries by type') }}</h2>
        <ul class="types">
          <li v-for="type in overview.types" :key="type.id" class="type-row">
            <span class="type-name">
              <EntityShape :shape="type.shape" :color="type.color" />
              {{ type.name }}
            </span>
            <span class="bar" aria-hidden="true">
              <span
                class="bar-fill"
                :style="{
                  width: entryTotal ? `${(type.count / entryTotal) * 100}%` : '0%',
                  background: colorVar(type.color),
                }"
              />
            </span>
            <strong class="num">{{ formatCount(type.count) }}</strong>
          </li>
        </ul>
      </section>

      <div class="row">
        <section v-if="chapters.length" class="nl-glass nl-glass--panel card" aria-labelledby="overview-chapters">
          <h2 id="overview-chapters">{{ label('最近編輯章節', 'Recently edited chapters') }}</h2>
          <ol class="list">
            <li v-for="chapter in chapters" :key="chapter.id">
              <button type="button" class="list-row list-link" @click="openChapter(chapter)">
                <span>{{ chapter.title }}</span>
                <span v-if="chapter.editedAt" class="caption">{{ formatAge(chapter.editedAt, now, label) }}</span>
                <span class="num">{{ formatCount(chapter.wordCount) }}</span>
              </button>
            </li>
          </ol>
        </section>

        <section class="nl-glass nl-glass--panel card" aria-labelledby="overview-recent">
          <h2 id="overview-recent">{{ label('最近編輯條目', 'Recently edited entries') }}</h2>
          <p v-if="recent.length === 0" class="caption">{{ label('尚無條目', 'No entries yet') }}</p>
          <ol v-else class="list">
            <li v-for="entry in recent" :key="entry.id">
              <button type="button" class="list-row list-link" @click="openEntry(entry)">
              <span class="entry-name">
                <EntityShape
                  v-if="typeById.get(entry.typeId)"
                  :shape="typeById.get(entry.typeId)?.shape ?? 'circle'"
                  :color="typeById.get(entry.typeId)?.color ?? ''"
                />
                {{ entry.name }}
                <span class="caption">{{ typeById.get(entry.typeId)?.name }}</span>
                <span v-if="entry.source !== 'own'" class="caption">{{ label('群組', 'Group') }}</span>
              </span>
              <span class="caption">{{ formatAge(entry.updatedAt, now, label) }}</span>
              </button>
            </li>
          </ol>
        </section>

        <section class="nl-glass nl-glass--panel card" aria-labelledby="overview-attention">
          <h2 id="overview-attention">{{ label('待處理', 'Needs attention') }}</h2>
          <ul class="list">
            <li v-for="group in attentionGroups" :key="group.key" class="attention">
              <details v-if="group.list.length">
                <summary class="attention-row">
                  <span class="num attention-count">{{ group.list.length }}</span>
                  <span>{{ group.title }}</span>
                </summary>
                <ul class="list nested">
                  <li v-for="entry in group.list" :key="entry.id" class="list-row">
                    <span>{{ entry.name }}</span>
                    <span class="caption">{{ typeById.get(entry.typeId)?.name }}</span>
                  </li>
                </ul>
              </details>
              <p v-else class="attention-row">
                <span class="num attention-count">0</span>
                <span>{{ group.title }}</span>
              </p>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </section>
</template>

<style scoped>
.overview { display: grid; gap: var(--space-4); align-content: start; min-height: 100%; padding: var(--space-4); box-sizing: border-box; }
.overview h1 { margin: 0; font-size: 22px; font-weight: 600; color: var(--ink); }
.overview h2 { margin: 0 0 var(--space-3); font-size: 13px; font-weight: 600; color: var(--ink-muted); }
.head { display: flex; align-items: center; gap: var(--space-3); }
.head .actions { display: flex; gap: var(--space-2); margin-inline-start: auto; }
.entry-name { display: inline-flex; align-items: center; gap: var(--space-2); }
.dot { width: 12px; height: 12px; border-radius: 50%; background: var(--ink-muted); flex: none; }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.tile, .card { display: grid; gap: var(--space-2); align-content: start; padding: var(--space-3); border-radius: var(--radius-lg); }
.row { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--space-3); }
.types, .list { display: grid; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.type-row { display: grid; grid-template-columns: minmax(96px, 160px) 1fr 48px; align-items: center; gap: var(--space-3); font-size: 13px; color: var(--ink); }
.type-name { display: inline-flex; align-items: center; gap: var(--space-2); }
.bar { height: 8px; border-radius: 4px; background: var(--surface-3); overflow: hidden; }
.bar-fill { display: block; height: 100%; border-radius: 4px; }
.list-row { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); margin: 0; font-size: 13px; color: var(--ink); }
.list-link { padding: 2px var(--space-2); margin: 0 calc(-1 * var(--space-2)); width: calc(100% + 2 * var(--space-2)); border: 0; border-radius: var(--radius-md); background: none; font: inherit; text-align: start; cursor: pointer; }
.list-link:hover { background: var(--surface-1); }
.nested { margin-top: var(--space-2); padding-left: var(--space-4); }
/* Count | text | chevron. Every row shares the grid, so text lines up whether or not it expands. */
.attention-row { display: grid; grid-template-columns: 32px minmax(0, 1fr) 16px; align-items: baseline; gap: var(--space-2); margin: 0; font-size: 13px; color: var(--ink); text-align: start; }
.attention-count { color: var(--accent-text); }
.attention summary { cursor: pointer; }
.attention summary::after { content: '▸'; color: var(--ink-muted); }
.attention details[open] > summary::after { content: '▾'; }
.num { justify-self: start; font-family: var(--font-mono); font-size: 22px; font-weight: 400; font-variant-numeric: tabular-nums; color: var(--ink); }
.caption { margin: 0; font-family: var(--font-mono); font-size: 11px; color: var(--ink-muted); }
@media (prefers-reduced-motion: no-preference) { .bar-fill { transition: width 200ms ease-out; } }
</style>
