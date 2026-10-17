<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import EntityShape from '@/components/db/EntityShape.vue'
import { getManuscriptBookWordCount } from '@/api/manuscript'
import { listEntrySummaries, getTypeCounts } from '@/api/summary'
import { listEvents, listRelationsForEntry } from '@/api/timeline'
import { listTypes } from '@/api/world'
import { useLabel } from '@/i18n/label'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

interface TypeStat {
  id: string
  name: string
  color: string
  shape: string
  count: number
}

interface Stats {
  entries: number
  types: TypeStat[]
  relations: number
  events: number
  /** Null in a group window, where the manuscript does not apply. */
  words: number | null
}

const label = useLabel()
const session = useSessionStore()
const toast = useToastStore()

const isGroup = computed(() => session.kind === 'group')
const loading = ref(true)
const stats = ref<Stats | null>(null)

// Relations are read per entry; the same relation can appear on both ends, so count by id.
async function loadRelationCount(entryIds: string[]): Promise<number> {
  const lists = await Promise.all(entryIds.map((id) => listRelationsForEntry(id)))
  return new Set(lists.flat().map((relation) => relation.id)).size
}

async function load() {
  loading.value = true
  try {
    const [types, counts, entries, events, words] = await Promise.all([
      listTypes(),
      getTypeCounts(),
      listEntrySummaries(null),
      listEvents(null),
      isGroup.value ? Promise.resolve(null) : getManuscriptBookWordCount(),
    ])
    const countByType = new Map(counts.map((count) => [count.typeId, count.count]))
    stats.value = {
      entries: counts.reduce((sum, count) => sum + count.count, 0),
      types: types.map(({ entryType }) => ({
        id: entryType.id,
        name: entryType.name,
        color: entryType.color,
        shape: entryType.shape,
        count: countByType.get(entryType.id) ?? 0,
      })),
      relations: await loadRelationCount(entries.map((entry) => entry.id)),
      events: events.length,
      words,
    }
  } catch (error) {
    stats.value = null
    toast.pushError(error)
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="overview" :aria-busy="loading">
    <h1>{{ isGroup ? label('群組概覽', 'Group overview') : label('概覽', 'Overview') }}</h1>

    <p v-if="loading" class="caption">{{ label('載入中…', 'Loading…') }}</p>

    <template v-else-if="stats">
      <p v-if="stats.entries === 0" class="caption">
        {{ label('尚無條目。建立條目後，數量會顯示在這裡。', 'No entries yet. Counts appear here once you add entries.') }}
      </p>

      <ul class="grid">
        <li class="tile">
          <span class="caption">{{ label('條目', 'Entries') }}</span>
          <strong class="num">{{ stats.entries }}</strong>
        </li>
        <li class="tile">
          <span class="caption">{{ label('關係', 'Relations') }}</span>
          <strong class="num">{{ stats.relations }}</strong>
        </li>
        <li class="tile">
          <span class="caption">{{ label('事件', 'Events') }}</span>
          <strong class="num">{{ stats.events }}</strong>
        </li>
        <li v-if="stats.words !== null" class="tile">
          <span class="caption">{{ label('總字數', 'Words') }}</span>
          <strong class="num">{{ stats.words }}</strong>
        </li>
      </ul>

      <h2>{{ label('各類型條目', 'Entries by type') }}</h2>
      <ul class="grid">
        <li v-for="type in stats.types" :key="type.id" class="tile">
          <span class="type">
            <EntityShape :shape="type.shape" :color="type.color" />
            {{ type.name }}
          </span>
          <strong class="num">{{ type.count }}</strong>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.overview { display: grid; gap: var(--space-4); align-content: start; min-height: 100%; padding: var(--space-4); box-sizing: border-box; }
.overview h2 { margin: var(--space-2) 0 0; font-size: 13px; font-weight: 600; color: var(--ink-muted); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: var(--space-3); margin: 0; padding: 0; list-style: none; }
.tile { display: grid; gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-1); }
.num { font-family: var(--font-mono); font-size: 22px; font-weight: 400; font-variant-numeric: tabular-nums; color: var(--ink); }
.caption { font-family: var(--font-mono); font-size: 11px; color: var(--ink-muted); }
.type { display: inline-flex; align-items: center; gap: var(--space-2); font-size: 13px; color: var(--ink); }
</style>
