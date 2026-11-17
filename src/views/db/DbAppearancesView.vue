<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import UiHelp from '@/ui/UiHelp.vue'
import ViewBar from '@/ui/UiViewBar.vue'
import { useLabel } from '@/i18n/label'
import {
  getManuscriptTree,
  getSceneAppearances,
  getScenesMentioning,
  type ManuscriptNode,
  type NodeKind,
} from '@/api/manuscript'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

interface Row {
  id: string
  parts: { kind: NodeKind; n: number }[]
  order: number[]
  count: number
}

const route = useRoute()
const db = useDbStore()
const session = useSessionStore()
const toast = useToastStore()
const label = useLabel()

function nodeLabel(kind: NodeKind, n: number): string {
  if (kind === 'volume') return label(`第 ${n} 卷`, `Volume ${n}`)
  if (kind === 'chapter') return label(`第 ${n} 章`, `Chapter ${n}`)
  return label(`場景 ${n}`, `Scene ${n}`)
}

function pathOf(row: Row): string {
  return row.parts.map((p) => nodeLabel(p.kind, p.n)).join(' › ')
}

const entryId = computed(() => String(route.params.entryId ?? ''))
const isGroup = computed(() => session.kind === 'group')

const rows = ref<Row[]>([])
const loaded = ref(false)
const failed = ref(false)
const sortKey = ref('order')

const sortOptions = computed(() => [
  { value: 'order', label: label('章節順序', 'Chapter order') },
  { value: 'mentions', label: label('提及次數', 'Mentions') },
])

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
  rows.value = []
  loaded.value = false
  failed.value = false
  try {
    if (!isGroup.value) rows.value = await loadRows(id)
  } catch (e) {
    failed.value = true
    toast.pushError(e)
  } finally {
    loaded.value = true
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
      parts: chain.map((n) => ({ kind: n.kind, n: ord.get(n.id) ?? 0 })),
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
    <UiHelp v-if="!loaded">{{ label('載入中…', 'Loading…') }}</UiHelp>
    <template v-else>
      <UiHelp v-if="isGroup" class="da__note">{{ label('群組沒有稿件，出現章節只在專案中顯示', 'Groups have no manuscript. Appearances show in projects only.') }}</UiHelp>
      <template v-else>
        <ViewBar
          :sort-options="sortOptions"
          :sort="sortKey"
          @update:sort="sortKey = $event"
        />
        <UiHelp v-if="rows.length === 0 && !failed">{{ label('這個條目還沒有出現在任何場景', 'This entry does not appear in any scene yet.') }}</UiHelp>
        <ul v-else-if="rows.length > 0" class="da__list">
          <li v-for="row in sorted" :key="row.id" class="da__item">
            <span class="da__path">{{ pathOf(row) }}</span>
            <span class="da__count">{{ label(`提及 ${row.count} 次`, `${row.count} mentions`) }}</span>
          </li>
        </ul>
      </template>
    </template>
  </div>
</template>

<style scoped>
.da { display: grid; align-content: start; gap: var(--cat-space-4); }
.da__note { margin: 0; }
.da__list { display: grid; gap: var(--cat-space-2); margin: 0; padding: 0; max-width: 640px; list-style: none; }
.da__item { display: flex; align-items: center; justify-content: space-between; gap: var(--cat-space-3); min-height: var(--cat-control-h); padding: 0 var(--cat-space-3); border-bottom: 1px solid var(--cat-line); color: var(--cat-ink); }
.da__path { min-width: 0; }
.da__count { flex: none; font: 400 var(--cat-text-sm) / 1 var(--cat-font-mono); color: var(--cat-sub); }
</style>
