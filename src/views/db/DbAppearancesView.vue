<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import ViewBar from '@/components/db/ViewBar.vue'
import { isIpcError } from '@/api/ipc'
import {
  getManuscriptTree,
  getSceneAppearances,
  getScenesMentioning,
  type ManuscriptNode,
  type NodeKind,
} from '@/api/manuscript'
import { getEntry, listEntryAliases, type EffectiveAlias, type EffectiveEntry } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'

interface Row {
  id: string
  path: string
  order: number[]
  count: number
}

const GENERIC_ERROR = '操作失敗，請再試一次'
const LABEL: Record<NodeKind, (n: number) => string> = {
  volume: (n) => `第 ${n} 卷`,
  chapter: (n) => `第 ${n} 章`,
  scene: (n) => `場景 ${n}`,
}

const route = useRoute()
const db = useDbStore()
const session = useSessionStore()

const typeId = computed(() => String(route.params.typeId ?? ''))
const entryId = computed(() => String(route.params.entryId ?? ''))
const type = computed(() => db.typeById(typeId.value))
const isGroup = computed(() => session.kind === 'group')

const entry = ref<EffectiveEntry | null>(null)
const aliases = ref<EffectiveAlias[]>([])
const rows = ref<Row[]>([])
const loadError = ref<string | null>(null)
const sortKey = ref('order')
const viewKey = ref('list')

const primaryName = computed(() => aliases.value.find((a) => a.isPrimary)?.text ?? '')

const sortOptions = [
  { value: 'order', label: '章節順序' },
  { value: 'mentions', label: '提及次數' },
]
const viewOptions = [{ value: 'list', label: '清單 List', icon: 'list' as const }]

const sorted = computed(() => {
  const list = [...rows.value]
  if (sortKey.value === 'mentions') {
    return list.sort((a, b) => b.count - a.count || compareOrder(a.order, b.order))
  }
  return list.sort((a, b) => compareOrder(a.order, b.order))
})

function compareOrder(a: number[], b: number[]): number {
  const shared = Math.min(a.length, b.length)
  for (let i = 0; i < shared; i++) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return a.length - b.length
}

// 1-based position among siblings, by `sort`.
function ordinals(nodes: ManuscriptNode[]): Map<string, number> {
  const byParent = new Map<string | null, ManuscriptNode[]>()
  for (const node of nodes) {
    const siblings = byParent.get(node.parentId) ?? []
    siblings.push(node)
    byParent.set(node.parentId, siblings)
  }
  const result = new Map<string, number>()
  for (const siblings of byParent.values()) {
    siblings.sort((a, b) => a.sort - b.sort)
    siblings.forEach((node, i) => result.set(node.id, i + 1))
  }
  return result
}

function chainOf(node: ManuscriptNode, byId: Map<string, ManuscriptNode>): ManuscriptNode[] {
  const chain: ManuscriptNode[] = []
  const seen = new Set<string>()
  let current: ManuscriptNode | undefined = node
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    chain.unshift(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return chain
}

async function load() {
  const id = entryId.value
  entry.value = null
  aliases.value = []
  rows.value = []
  loadError.value = null
  try {
    const [found, list] = await Promise.all([getEntry(id), listEntryAliases(id)])
    if (entryId.value !== id) return
    entry.value = found
    aliases.value = list
    if (!isGroup.value) rows.value = await loadRows(id)
  } catch (e) {
    if (entryId.value !== id) return
    loadError.value = isIpcError(e) && e.code === 'notFound' ? '找不到這個條目 Entry not found' : GENERIC_ERROR
  }
}

async function loadRows(id: string): Promise<Row[]> {
  const [sceneIds, tree] = await Promise.all([getScenesMentioning(id), getManuscriptTree()])
  const byId = new Map(tree.map((n) => [n.id, n]))
  const ord = ordinals(tree)
  const scenes = sceneIds.filter((sid) => byId.has(sid))
  const appearances = await Promise.all(scenes.map((sid) => getSceneAppearances(sid)))
  return scenes.map((sid, i) => {
    const chain = chainOf(byId.get(sid)!, byId)
    return {
      id: sid,
      path: chain.map((n) => LABEL[n.kind](ord.get(n.id) ?? 0)).join(' › '),
      order: chain.map((n) => ord.get(n.id) ?? 0),
      count: appearances[i].find((a) => a.entryId === id)?.count ?? 0,
    }
  })
}

watch(entryId, load, { immediate: true })

onMounted(() => {
  if (db.types.length === 0) void db.loadTypes()
})
</script>

<template>
  <div class="da">
    <p v-if="loadError" role="alert" class="nl-help nl-help--error">{{ loadError }}</p>
    <template v-else-if="entry">
      <EntryHeader
        :type-id="typeId"
        :entry-id="entryId"
        :entry-name="primaryName"
        :type-name="type?.entryType.name ?? ''"
        :type-shape="type?.entryType.shape ?? 'circle'"
        :type-color="type?.entryType.color ?? ''"
        :source="entry.source"
        tab="appearances"
      />

      <p v-if="isGroup" class="nl-help da__note">群組沒有稿件，出現章節只在專案中顯示</p>
      <template v-else>
        <ViewBar
          :sort-options="sortOptions"
          :view-options="viewOptions"
          :sort="sortKey"
          :view="viewKey"
          @update:sort="sortKey = $event"
          @update:view="viewKey = $event"
        />
        <p v-if="rows.length === 0" class="nl-help">這個條目還沒有出現在任何場景</p>
        <ul v-else class="da__list">
          <li v-for="row in sorted" :key="row.id" class="da__item">
            <span class="da__path">{{ row.path }}</span>
            <span class="nl-num">提及 {{ row.count }} 次</span>
          </li>
        </ul>
      </template>
    </template>
  </div>
</template>

<style scoped>
.da {
  display: grid;
  align-content: start;
  gap: var(--space-4);
  min-height: 100%;
  padding: var(--space-5);
}
.da :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.da__note {
  margin: 0;
}
.da__list {
  display: grid;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  max-width: 640px;
  list-style: none;
}
.da__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: var(--control-md);
  padding: 0 var(--space-3);
  border-bottom: 1px solid var(--border);
  color: var(--ink);
}
.da__path {
  min-width: 0;
}
</style>
