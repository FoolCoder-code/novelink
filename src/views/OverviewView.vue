<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { colorVar } from '@/db/entityVisual'
import { getManuscriptBookWordCount, getManuscriptTree, getManuscriptWordCounts } from '@/api/manuscript'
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
import UiButton from '@/ui/UiButton.vue'
import UiDisclosure from '@/ui/UiDisclosure.vue'
import UiGrid from '@/ui/UiGrid.vue'
import UiMeter from '@/ui/UiMeter.vue'
import UiPage from '@/ui/UiPage.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiRow from '@/ui/UiRow.vue'
import UiRows from '@/ui/UiRows.vue'
import UiShapeMark from '@/ui/UiShapeMark.vue'
import UiStat from '@/ui/UiStat.vue'
import UiStats from '@/ui/UiStats.vue'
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
const chapters = computed(() => overview.value?.manuscript?.chapters ?? [])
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

function continueWriting() {
  if (continueScene.value) void router.push(`/write/${continueScene.value.id}`)
}

async function loadManuscript(): Promise<Manuscript> {
  const [book, tree, wordCounts] = await Promise.all([
    getManuscriptBookWordCount(),
    getManuscriptTree(),
    getManuscriptWordCounts(),
  ])
  const chapters = tree
    .filter((node) => node.kind === 'chapter')
    .map((node) => ({ id: node.id, title: node.title, wordCount: wordCounts[node.id]?.words ?? node.wordCount }))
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
  <UiPage :title="session.info?.name ?? label('概覽', 'Overview')" :caption="subtitle()" :aria-busy="loading">
    <template #actions>
      <UiButton @click="openSettings">
        {{ isGroup ? label('群組設定', 'Group settings') : label('專案設定', 'Project settings') }}
      </UiButton>
      <UiButton v-if="continueScene" variant="primary" @click="continueWriting">
        {{ label('繼續寫作', 'Continue writing') }} {{ continueScene.title }}
      </UiButton>
    </template>

    <p v-if="loading" class="overview__note">{{ label('載入中…', 'Loading…') }}</p>

    <template v-else-if="overview">
      <UiStats>
        <UiStat v-if="overview.manuscript" :label="label('全書字數', 'Words')" :value="formatCount(overview.manuscript.words)" />
        <UiStat
          :label="label('條目', 'Entries')"
          :value="formatCount(entryTotal)"
          :note="label(`${typesInUse} 類型 · 孤立 ${isolatedCount}`, `${typesInUse} types · ${isolatedCount} isolated`)"
        />
        <UiStat
          :label="label('關係', 'Relations')"
          :value="formatCount(overview.relations)"
          :note="`${label('平均每條目', 'Per entry')} ${averageRelations}`"
        />
        <UiStat :label="label('事件', 'Events')" :value="formatCount(overview.events)" />
      </UiStats>

      <p v-if="entryTotal === 0" class="overview__note">
        {{ label('尚無條目。建立條目後，數量會顯示在這裡。', 'No entries yet. Counts appear here once you add entries.') }}
      </p>

      <UiPanel :title="label('條目分佈', 'Entries by type')" heading-id="overview-types">
        <UiRows>
          <UiRow v-for="type in overview.types" :key="type.id">
            <UiShapeMark :shape="type.shape" :color="colorVar(type.color)" />
            {{ type.name }}
            <template #meter>
              <UiMeter :ratio="entryTotal ? type.count / entryTotal : 0" :color="colorVar(type.color)" />
            </template>
            <template #end>{{ formatCount(type.count) }}</template>
          </UiRow>
        </UiRows>
      </UiPanel>

      <UiGrid>
        <UiPanel v-if="chapters.length" :title="label('章節', 'Chapters')" heading-id="overview-chapters">
          <UiRows>
            <UiRow v-for="chapter in chapters" :key="chapter.id">
              {{ chapter.title }}
              <template #end>{{ formatCount(chapter.wordCount) }}</template>
            </UiRow>
          </UiRows>
        </UiPanel>

        <UiPanel :title="label('最近編輯', 'Recent')" heading-id="overview-recent">
          <p v-if="recent.length === 0" class="overview__note">{{ label('尚無條目', 'No entries yet') }}</p>
          <UiRows v-else>
            <UiRow v-for="entry in recent" :key="entry.id">
              <UiShapeMark
                v-if="typeById.get(entry.typeId)"
                :shape="typeById.get(entry.typeId)?.shape ?? 'circle'"
                :color="colorVar(typeById.get(entry.typeId)?.color ?? '')"
              />
              {{ entry.name }}
              <span class="overview__note">{{ typeById.get(entry.typeId)?.name }}</span>
              <span v-if="entry.source !== 'own'" class="overview__note">{{ label('群組', 'Group') }}</span>
              <template #end>{{ formatAge(entry.updatedAt, now, label) }}</template>
            </UiRow>
          </UiRows>
        </UiPanel>

        <UiPanel :title="label('待處理', 'Needs attention')" heading-id="overview-attention">
          <UiRows>
            <li v-for="group in attentionGroups" :key="group.key">
              <UiDisclosure :title="group.title" :expandable="group.list.length > 0">
                <template #lead>{{ group.list.length }}</template>
                <UiRows>
                  <UiRow v-for="entry in group.list" :key="entry.id">
                    {{ entry.name }}
                    <template #end>{{ typeById.get(entry.typeId)?.name }}</template>
                  </UiRow>
                </UiRows>
              </UiDisclosure>
            </li>
          </UiRows>
        </UiPanel>
      </UiGrid>
    </template>
  </UiPage>
</template>

<style scoped>
.overview__note { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }
</style>
