<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Maximize, ZoomIn, ZoomOut } from 'lucide-vue-next'
import {
  GRAPH_SETTINGS_DEFAULTS,
  clearGraphPositions,
  getGraphData,
  getGraphPositions,
  getGraphSettings,
  setGraphPositions,
  setGraphSettings,
  type GraphData,
  type GraphPosition,
  type GraphSettings,
  type GraphSettingsPatch,
} from '@/api/graph'
import { listTypes, type EntryType } from '@/api/world'
import GraphCanvas from '@/components/graph/GraphCanvas.vue'
import GraphFilterCard, { type KindRow, type TypeRow } from '@/components/graph/GraphFilterCard.vue'
import GraphInspector, { type InspectorTarget } from '@/components/graph/GraphInspector.vue'
import { type Connection, type ConnectionTarget } from '@/graph/connections'
import { filterAliasesOff } from '@/graph/edgeFilter'
import { visibleGraph } from '@/graph/filter'
import { layoutAll, relax, settleLayout, type LayoutLink, type LayoutNode, type Point } from '@/graph/layout'
import type { PlanEdge, PlanNode } from '@/graph/drawPlan'
import type { MovedPoint } from '@/graph/physics'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useInspectorPanel } from '@/composables/useInspectorPanel'
import { useLabel } from '@/i18n/label'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { debounce } from '@/utils/debounce'

/** Above this many visible nodes the canvas stays empty until filters bring the count down. */
const MAX_VISIBLE_NODES = 1500
const POSITION_SAVE_MS = 400
const SETTINGS_SAVE_MS = 300
const SLIDER_RELAX_MS = 150
const SLIDER_ITERATIONS = 120
const FALLBACK_COLOR = 'ink-muted'

interface Placed extends Point {
  pinned: boolean
}

interface TypeInfo {
  name: string
  color: string
  shape: string
}

const label = useLabel()
const router = useRouter()
const session = useSessionStore()
const toast = useToastStore()
const { entryPath } = useEntryNavigation()

const loading = ref(true)
const failed = ref(false)
const graph = ref<GraphData | null>(null)
const types = ref(new Map<string, TypeInfo>())
const settings = ref<GraphSettings>(structuredClone(GRAPH_SETTINGS_DEFAULTS))
const placed = ref(new Map<string, Placed>())
const selectedId = ref<string | null>(null)
const focus = ref(false)
const hops = ref(1)
const canvas = ref<InstanceType<typeof GraphCanvas> | null>(null)
const pendingPositions = new Map<string, GraphPosition>()
let layoutRound = 1

const loadFailedText = () => label('無法載入關係圖。', 'Could not load the graph.')

const visible = computed(() => {
  if (!graph.value) return { nodes: [], edges: [] }
  const center = focus.value && selectedId.value !== null ? { centerId: selectedId.value, hops: hops.value } : null
  const data = { ...graph.value, edges: filterAliasesOff(graph.value.edges, settings.value.filters.showAliasOff) }
  return visibleGraph(data, settings.value.filters, center)
})
const overLimit = computed(() => visible.value.nodes.length > MAX_VISIBLE_NODES)

function typeOf(typeId: string): TypeInfo {
  return types.value.get(typeId) ?? { name: typeId, color: FALLBACK_COLOR, shape: 'circle' }
}

const drawnNodes = computed<PlanNode[]>(() => {
  if (overLimit.value) return []
  return visible.value.nodes.map((node) => {
    const type = typeOf(node.typeId)
    const at = placed.value.get(node.id) ?? { x: 0, y: 0, pinned: false }
    return {
      id: node.id,
      name: node.name,
      shape: type.shape,
      color: type.color,
      hasImage: node.hasImage,
      x: at.x,
      y: at.y,
    }
  })
})

const drawnEdges = computed<PlanEdge[]>(() => {
  if (overLimit.value) return []
  return visible.value.edges.map((edge) => ({
    id: edge.id,
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    kind: edge.kind,
    bidirectional: edge.bidirectional,
    aliasesEnabled: edge.aliasesEnabled,
  }))
})

const typeRows = computed<TypeRow[]>(() => {
  const nodes = graph.value?.nodes ?? []
  return [...types.value].map(([id, type]) => ({
    id,
    name: type.name,
    color: type.color,
    shape: type.shape,
    count: nodes.filter((node) => node.typeId === id).length,
  }))
})

const kindRows = computed<KindRow[]>(() => {
  const counts = new Map<string, number>()
  for (const edge of graph.value?.edges ?? []) counts.set(edge.kind, (counts.get(edge.kind) ?? 0) + 1)
  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([kind, count]) => ({ kind, count }))
})

const selectedNode = computed(() => graph.value?.nodes.find((node) => node.id === selectedId.value) ?? null)
useInspectorPanel(
  computed(() => selectedNode.value !== null),
  () => (selectedId.value = null),
)

function targetOf(id: string): (InspectorTarget & ConnectionTarget) | null {
  const node = graph.value?.nodes.find((item) => item.id === id)
  if (!node) return null
  const type = typeOf(node.typeId)
  return {
    id: node.id,
    name: node.name,
    handle: node.handle,
    typeId: node.typeId,
    typeName: type.name,
    shape: type.shape,
    color: type.color,
  }
}

const inspector = computed(() => {
  const node = selectedNode.value
  if (!node) return null
  const connections: Connection[] = []
  for (const edge of graph.value?.edges ?? []) {
    if (edge.sourceId !== node.id && edge.targetId !== node.id) continue
    const other = targetOf(edge.sourceId === node.id ? edge.targetId : edge.sourceId)
    if (!other) continue
    const direction = edge.bidirectional ? 'both' : edge.sourceId === node.id ? 'out' : 'in'
    connections.push({ edgeId: edge.id, kind: edge.kind, direction, other })
  }
  return { target: targetOf(node.id)!, connections }
})

const caption = computed(() => {
  if (!graph.value) return ''
  const parts = [
    `${visible.value.nodes.length} ${label('節點', 'nodes')}`,
    `${visible.value.edges.length} ${label('關係', 'relations')}`,
  ]
  if (selectedNode.value) parts.push(`${label('已選', 'Selected')} ${selectedNode.value.name}`)
  return parts.join(' · ')
})

function overLimitText(): string {
  return label(
    `節點超過 ${MAX_VISIBLE_NODES} 個，請先用類型或搜尋篩選。`,
    `More than ${MAX_VISIBLE_NODES} nodes. Filter by type or search first.`,
  )
}

const notice = computed(() => {
  if (loading.value) return label('載入中…', 'Loading…')
  if (failed.value) return loadFailedText()
  if (!graph.value || graph.value.nodes.length === 0) return label('尚無條目可顯示。', 'No entries to show yet.')
  if (overLimit.value) return overLimitText()
  if (visible.value.nodes.length === 0) return label('沒有符合篩選條件的條目。', 'No entries match the filters.')
  return null
})

function linksOf(data: GraphData): LayoutLink[] {
  const ids = new Set(data.nodes.map((node) => node.id))
  return data.edges
    .filter((edge) => ids.has(edge.sourceId) && ids.has(edge.targetId))
    .map((edge) => ({ source: edge.sourceId, target: edge.targetId }))
}

/** Stored positions are kept. Nodes without one are placed by `settleLayout`, or laid out from scratch when nothing is stored. */
function applyGraph(next: GraphData, previous: Map<string, Placed>) {
  graph.value = next
  const ids = next.nodes.map((node) => node.id)
  const known = new Map([...previous].filter(([id]) => ids.includes(id)))
  const links = linksOf(next)
  const forces = settings.value.forces
  const changed =
    known.size === 0
      ? layoutAll(ids, links, forces, layoutRound)
      : settleLayout(
          next.nodes.map((node) => {
            const at = known.get(node.id)
            return { id: node.id, pinned: at?.pinned ?? false, x: at?.x, y: at?.y }
          }),
          links,
          forces,
          layoutRound,
        )
  for (const [id, point] of changed) known.set(id, { x: point.x, y: point.y, pinned: known.get(id)?.pinned ?? false })
  placed.value = known
  queuePositionSave([...changed.keys()])
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    const [data, stored, saved, typeList] = await Promise.all([
      getGraphData(),
      getGraphPositions(),
      getGraphSettings(),
      listTypes(),
    ])
    settings.value = saved
    types.value = new Map(typeList.map((item: { entryType: EntryType }) => [item.entryType.id, item.entryType]))
    applyGraph(data, new Map(stored.map((p) => [p.entryId, { x: p.x, y: p.y, pinned: false }])))
    await nextTick()
    canvas.value?.fit()
  } catch (error) {
    failed.value = true
    toast.pushError(error, loadFailedText())
  } finally {
    loading.value = false
  }
}

/** Re-reads the graph when its version changed elsewhere. Same version means nothing to redraw. */
async function refreshIfChanged() {
  if (!graph.value || loading.value) return
  try {
    const data = await getGraphData()
    if (data.version !== graph.value.version) applyGraph(data, new Map(placed.value))
  } catch (error) {
    toast.pushError(error)
  }
}

const savePositions = debounce(flushPositions, POSITION_SAVE_MS)

function queuePositionSave(ids: string[]) {
  for (const id of ids) {
    const at = placed.value.get(id)
    if (at) pendingPositions.set(id, { entryId: id, x: at.x, y: at.y, pinned: at.pinned })
  }
  if (ids.length > 0) savePositions.call()
}

function flushPositions() {
  if (pendingPositions.size === 0) return
  const batch = [...pendingPositions.values()]
  pendingPositions.clear()
  setGraphPositions(batch).catch((error) => toast.pushError(error))
}

function onDrag(id: string, x: number, y: number) {
  placed.value.set(id, { x, y, pinned: false })
}

function onDragEnd(id: string) {
  queuePositionSave([id])
}

/** Runs every frame while followers move. One replacement of the map keeps it to a single reactive update. */
function onFollow(moves: MovedPoint[]) {
  const next = new Map(placed.value)
  for (const move of moves) next.set(move.id, { x: move.x, y: move.y, pinned: false })
  placed.value = next
}

function onFollowEnd(moves: MovedPoint[]) {
  const next = new Map(placed.value)
  for (const move of moves) next.set(move.id, { x: move.x, y: move.y, pinned: false })
  placed.value = next
  queuePositionSave(moves.map((move) => move.id))
}

async function relayout() {
  if (!graph.value) return
  layoutRound++
  const ids = graph.value.nodes.map((node) => node.id)
  const next = layoutAll(ids, linksOf(graph.value), settings.value.forces, layoutRound)
  placed.value = new Map([...next].map(([id, point]) => [id, { x: point.x, y: point.y, pinned: false }]))
  pendingPositions.clear()
  canvas.value?.fit()
  try {
    await clearGraphPositions()
    await setGraphPositions([...placed.value].map(([entryId, at]) => ({ entryId, ...at })))
  } catch (error) {
    toast.pushError(error)
  }
}

/** Slider changes relax unpinned nodes from where they are. Pinned nodes stay put. */
const relaxSoon = debounce(relaxUnpinned, SLIDER_RELAX_MS)

function relaxUnpinned() {
  if (!graph.value) return
  const nodes: LayoutNode[] = graph.value.nodes.map((node) => {
    const at = placed.value.get(node.id)
    return { id: node.id, pinned: at?.pinned ?? false, x: at?.x, y: at?.y }
  })
  const out = relax(nodes, linksOf(graph.value), settings.value.forces, layoutRound, SLIDER_ITERATIONS)
  const moved: string[] = []
  for (const [id, point] of out) {
    const at = placed.value.get(id)
    if (!at || at.pinned) continue
    placed.value.set(id, { x: point.x, y: point.y, pinned: false })
    moved.push(id)
  }
  queuePositionSave(moved)
}

const saveSettings = debounce(flushSettings, SETTINGS_SAVE_MS)

function changeSettings(patch: GraphSettingsPatch) {
  settings.value = {
    filters: { ...settings.value.filters, ...patch.filters },
    display: { ...settings.value.display, ...patch.display },
    forces: { ...settings.value.forces, ...patch.forces },
  }
  saveSettings.call()
  if (patch.forces) relaxSoon.call()
}

/** Sends the whole current settings, so a burst of changes becomes one write. */
function flushSettings() {
  const { filters, display, forces } = settings.value
  setGraphSettings({ filters, display, forces }).catch((error) => toast.pushError(error))
}

function resetForces() {
  changeSettings({ forces: { ...GRAPH_SETTINGS_DEFAULTS.forces } })
}

/** Selects a neighbor from the connection list and pans the canvas to it. */
function selectNeighbor(id: string) {
  selectedId.value = id
  canvas.value?.centerOn(id)
}

function openEntry() {
  if (selectedNode.value) router.push(entryPath(selectedNode.value.typeId, selectedNode.value.id))
}

function addRelation() {
  const node = selectedNode.value
  if (!node) return
  const base = session.kind === 'group' ? '/group/db' : '/db'
  router.push(`${base}/${node.typeId}/${node.id}/relations`)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && selectedId.value !== null) selectedId.value = null
}

watch(overLimit, (over) => {
  if (over) toast.push(overLimitText(), 'info')
})

onMounted(() => {
  void load()
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('focus', refreshIfChanged)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('focus', refreshIfChanged)
})
</script>

<template>
  <main class="graph-page" :aria-busy="loading">
    <h1 class="graph-sr">{{ label('關係圖', 'Graph') }}</h1>

    <div class="graph-stage">
      <div class="graph-stage__canvas">
        <GraphCanvas
          ref="canvas"
          :nodes="drawnNodes"
          :edges="drawnEdges"
          :selected-id="selectedId"
          :display="settings.display"
          :forces="settings.forces"
          @select="selectedId = $event"
          @drag="onDrag"
          @drag-end="onDragEnd"
          @follow="onFollow"
          @follow-end="onFollowEnd"
        />

        <div class="graph-stage__dock">
          <GraphFilterCard
            :settings="settings"
            :types="typeRows"
            :kinds="kindRows"
            :show-aliases-off="settings.filters.showAliasOff"
            @change="changeSettings"
            @aliases-off="changeSettings({ filters: { showAliasOff: $event } })"
            @relayout="relayout"
            @reset="resetForces"
          />

          <div class="graph-stage__zoom" role="group" :aria-label="label('縮放', 'Zoom')">
            <button type="button" class="nl-btn nl-btn--ghost" :aria-label="label('放大 Zoom in', 'Zoom in')" @click="canvas?.zoomBy(1.25)">
              <ZoomIn :size="16" aria-hidden="true" />
            </button>
            <button type="button" class="nl-btn nl-btn--ghost" :aria-label="label('縮小 Zoom out', 'Zoom out')" @click="canvas?.zoomBy(0.8)">
              <ZoomOut :size="16" aria-hidden="true" />
            </button>
            <button type="button" class="nl-btn nl-btn--ghost" :aria-label="label('符合視窗 Fit', 'Fit')" @click="canvas?.fit()">
              <Maximize :size="16" aria-hidden="true" />
            </button>
          </div>
        </div>

        <p v-if="notice" class="graph-stage__notice" role="status">
          {{ notice }}
          <button v-if="failed" type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="load">
            {{ label('重試', 'Retry') }}
          </button>
        </p>

        <ul class="graph-sr" :aria-label="label('條目清單', 'Entries')">
          <li v-for="node in drawnNodes" :key="node.id">
            <button type="button" :aria-pressed="node.id === selectedId" @click="selectedId = node.id">{{ node.name }}</button>
          </li>
        </ul>
      </div>

    </div>

    <Teleport defer to="#shell-inspector">
      <GraphInspector
        :node="inspector?.target ?? null"
        :connections="inspector?.connections ?? []"
        :focus="focus"
        :hops="hops"
        @open="openEntry"
        @add-relation="addRelation"
        @select="selectNeighbor"
        @update:focus="focus = $event"
        @update:hops="hops = $event"
      />
    </Teleport>

    <footer class="graph-status">
      <span v-if="caption">{{ caption }}</span>
    </footer>
  </main>
</template>

<style scoped>
.graph-page {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--surface-0);
  color: var(--ink);
}

.graph-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
  padding: 0;
}

.graph-stage {
  flex: 1;
  min-height: 0;
  display: flex;
}

.graph-stage__canvas {
  position: relative;
  flex: 1;
  min-width: 0;
}

/* One column holds the card and the zoom group, so the card shrinks above the zoom controls. */
.graph-stage__dock {
  position: absolute;
  top: 12px;
  left: 12px;
  bottom: 12px;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  pointer-events: none;
}

.graph-stage__dock > * {
  pointer-events: auto;
}

.graph-stage__zoom {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 8px;
}

.graph-stage__notice {
  position: absolute;
  top: 12px;
  right: 12px;
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 12px;
}

.graph-status {
  height: 28px;
  display: flex;
  align-items: center;
  padding: 0 12px;
  border-top: 1px solid var(--border);
  background: var(--surface-1);
  font-size: 12px;
  color: var(--ink-muted);
}
</style>
