<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  GRAPH_SETTINGS_DEFAULTS,
  clearGraphPositions,
  getGraphData,
  getGraphPositions,
  getGraphSettings,
  setGraphPositions,
  setGraphSettings,
  type GraphData,
  type GraphNode,
  type GraphPosition,
  type GraphSettings,
  type GraphSettingsPatch,
} from '@/api/graph'
import { listTypes, type EntryType } from '@/api/world'
import GraphCanvas from '@/components/graph/GraphCanvas.vue'
import type { KindRow, TypeRow } from '@/components/graph/GraphFilters.vue'
import GraphSidebar from '@/components/graph/GraphSidebar.vue'
import GraphInspector, { type InspectorTarget } from '@/components/graph/GraphInspector.vue'
import { type Connection, type ConnectionTarget } from '@/graph/connections'
import { filterAliasesOff } from '@/graph/edgeFilter'
import { countKinds, rareMinimum, visibleGraph, type VisibleGraph } from '@/graph/filter'
import { neighborMap, placeNew, type LayoutLink, type Point } from '@/graph/layout'
import type { DirectoryRow } from '@/graph/directory'
import type { PlanEdge, PlanNode } from '@/graph/drawPlan'
import { degreeMap } from '@/graph/scale'
import { WARM } from '@/graph/physics'
import { graphLeft, useGraphLayout } from '@/composables/useGraphLayout'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useInspectorPanel } from '@/composables/useInspectorPanel'
import { useLabel } from '@/i18n/label'
import { useAppearanceStore } from '@/stores/appearance'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { usePageReload } from '@/stores/undo'
import { parseViewport, type Viewport } from '@/graph/viewport'
import { debounce } from '@/utils/debounce'

const POSITION_SAVE_MS = 400
const VIEW_SAVE_MS = 400
const SETTINGS_SAVE_MS = 300
const SLIDER_ADJUST_MS = 150
const FILTER_ARRANGE_MS = 150
const FALLBACK_COLOR = 'ink-muted'

interface TypeInfo {
  name: string
  color: string
  shape: string
}

const label = useLabel()
const router = useRouter()
const session = useSessionStore()
const appearance = useAppearanceStore()
const toast = useToastStore()
const { entryPath } = useEntryNavigation()

const loading = ref(true)
const failed = ref(false)
const graph = ref<GraphData | null>(null)
const types = ref(new Map<string, TypeInfo>())
const settings = ref<GraphSettings>(structuredClone(GRAPH_SETTINGS_DEFAULTS))
/** Where the nodes of the whole graph are. A moving graph changes it in place, and only its end puts a new map here. */
const placed = shallowRef(new Map<string, Point>())
/**
 * Where the nodes that the filters leave stand, or null when nothing is hidden. They are laid out by
 * themselves, always from `placed`, so the same filters give the same picture. Never stored.
 */
const apart = shallowRef<Map<string, Point> | null>(null)
/** `apart` without the nodes that only the selection brings in. */
let apartBase = new Map<string, Point>()
/** The nodes that the filters left when `arrange` ran last. */
let arranged: GraphNode[] = []
/** How the filtered graph appears: eased, eased and brought into view, or at once when the page opens. */
let entrance: 'ease' | 'fit' | 'open' | 'open-fit' = 'ease'
/** An entry to centre as soon as it has a place. */
let centreNext: string | null = null
const selectedId = ref<string | null>(null)
const focus = ref(false)
const hops = ref(1)
const canvas = ref<InstanceType<typeof GraphCanvas> | null>(null)
const zoomPercent = computed(() => Math.round((canvas.value?.zoom ?? 1) * 100))
const pendingPositions = new Map<string, GraphPosition>()
/** The positions as they are stored. */
let saved = new Map<string, Point>()
let layoutRound = 1
/**
 * What the last layout was for. After `grow` was cut short, where its nodes are is no layout yet.
 * The last three move only what the filters leave: all of it, what the selection brought in, a drag.
 */
let mode: 'grow' | 'adjust' | 'settle' | 'drag' | 'apart' | 'extras' | 'apart-drag' | null = null
const ofWhole = () => mode !== 'apart' && mode !== 'extras' && mode !== 'apart-drag'
let closed = false
/** The project this page showed when it closed. */
let closedProject: string | undefined

const loadFailedText = () => label('無法載入關係圖。', 'Could not load the graph.')

/** A main type that was deleted counts as none, or the graph would be empty. */
const filters = computed(() => {
  const { mainTypeId, ...rest } = settings.value.filters
  return { ...rest, mainTypeId: mainTypeId !== null && types.value.has(mainTypeId) ? mainTypeId : null }
})

function filtered(selected: string | null): VisibleGraph {
  if (!graph.value) return { nodes: [], edges: [], reachable: new Set() }
  const center = focus.value && selectedId.value !== null ? { centerId: selectedId.value, hops: hops.value } : null
  const data = { ...graph.value, edges: filterAliasesOff(graph.value.edges, filters.value.showAliasOff) }
  return visibleGraph(data, filters.value, selected, center)
}

/** What the filters leave, whatever is selected. */
const base = computed(() => filtered(null))
const hidesSome = computed(() => base.value.nodes.length < (graph.value?.nodes.length ?? 0))
const visible = computed(() => {
  // Without these two filters a selection changes nothing here, so the graph is not built again for it.
  const follows = filters.value.mainTypeId !== null || filters.value.rareKinds !== 'off'
  return follows && selectedId.value !== null ? filtered(selectedId.value) : base.value
})

function typeOf(typeId: string): TypeInfo {
  return types.value.get(typeId) ?? { name: typeId, color: FALLBACK_COLOR, shape: 'circle' }
}

const drawnNodes = computed<PlanNode[]>(() =>
  visible.value.nodes.flatMap((node) => {
    const at = (apart.value ?? placed.value).get(node.id)
    if (!at) return []
    const type = typeOf(node.typeId)
    return [{ id: node.id, name: node.name, shape: type.shape, color: type.color, hasImage: node.hasImage, x: at.x, y: at.y }]
  }),
)

const drawnEdges = computed<PlanEdge[]>(() =>
  visible.value.edges.map((edge) => ({
    id: edge.id,
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    kind: edge.kind,
    bidirectional: edge.bidirectional,
    aliasesEnabled: edge.aliasesEnabled,
  })),
)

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

const kindCounts = computed(() => countKinds(filterAliasesOff(graph.value?.edges ?? [], filters.value.showAliasOff)))
const kindRows = computed<KindRow[]>(() => {
  return [...kindCounts.value].map(([kind, count]) => ({ kind, count }))
})

const rareBelow = computed(() => rareMinimum(kindCounts.value, filters.value))
const degrees = computed(() => degreeMap(graph.value?.edges ?? []))

const directoryRows = computed<DirectoryRow[]>(() => {
  if (!graph.value) return []
  const inGraph = new Set(visible.value.nodes.map((node) => node.id))
  return graph.value.nodes.map((node) => {
    const type = typeOf(node.typeId)
    return { shown: inGraph.has(node.id), id: node.id, name: node.name, handle: node.handle, typeId: node.typeId, typeName: type.name, shape: type.shape, color: type.color, relations: degrees.value.get(node.id) ?? 0, hidden: !visible.value.reachable.has(node.id) }
  })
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

const notice = computed(() => {
  if (loading.value) return label('載入中…', 'Loading…')
  if (failed.value) return loadFailedText()
  if (!graph.value || graph.value.nodes.length === 0) return label('尚無條目可顯示。', 'No entries to show yet.')
  if (visible.value.nodes.length === 0) return label('沒有符合篩選條件的條目。', 'No entries match the filters.')
  if (layout.running.value === 'hidden' && drawnNodes.value.length === 0) return label('排版中…', 'Arranging…')
  return null
})

function linksOf(data: Pick<GraphData, 'nodes' | 'edges'>): LayoutLink[] {
  const ids = new Set(data.nodes.map((node) => node.id))
  return data.edges
    .filter((edge) => ids.has(edge.sourceId) && ids.has(edge.targetId))
    .map((edge) => ({ source: edge.sourceId, target: edge.targetId }))
}

const layout = useGraphLayout({
  show(at) {
    const positions = ofWhole() ? placed.value : apart.value!
    for (const [id, point] of at) positions.set(id, point)
    canvas.value?.move(positions)
  },
  rest(at) {
    if (!ofWhole()) return restApart(at)
    // Longer numbers come back from the database a hair different, and the filtered graph starts from them.
    for (const point of at.values()) Object.assign(point, { x: Math.round(point.x * 100) / 100, y: Math.round(point.y * 100) / 100 })
    placed.value = new Map([...placed.value, ...at])
    queuePositionSave()
    void nextTick(() => canvas.value?.grown())
    arrange()
  },
  async leave(at) {
    // Another project may be open by now.
    if (!ofWhole() || session.info?.id !== closedProject) return
    await setGraphPositions([...at].map(([entryId, { x, y }]) => ({ entryId, x, y, pinned: false })))
  },
})

const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

const inputOf = (data: Pick<GraphData, 'nodes' | 'edges'>) => ({ ids: data.nodes.map((node) => node.id), links: linksOf(data), forces: settings.value.forces })

/** Nothing is stored: every node starts near the middle and the forces spread them. */
function growGraph() {
  const input = inputOf(graph.value!)
  const at = placeNew(input.ids, input.links, new Map(), layoutRound)
  const hidden = hidesSome.value || prefersReducedMotion()
  mode = 'grow'
  if (!hidesSome.value) canvas.value?.grow()
  placed.value = hidden ? new Map() : at
  if (at.size > 0) layout.start({ ...input, at, alpha: 1, hidden })
}

/** Every node moves from where it is, because the forces changed. */
function adjustGraph() {
  const input = inputOf(graph.value!)
  mode = 'adjust'
  placed.value = new Map([...placed.value, ...placeNew(input.ids, input.links, placed.value, layoutRound)])
  layout.start({ ...input, at: placed.value, alpha: WARM, hidden: hidesSome.value || prefersReducedMotion() })
}

/** Stored positions are used as they are. Only nodes without one are placed, and a layout that was running starts over. */
function applyGraph(next: GraphData) {
  const interrupted = layout.running.value ? mode : null
  layout.stop()
  mode = null
  graph.value = next
  // The layout that follows is for these, so the watcher need not ask for one.
  arranged = base.value.nodes
  const known = new Map(next.nodes.flatMap(({ id }) => (placed.value.has(id) ? [[id, placed.value.get(id)!] as const] : [])))
  for (const id of [...pendingPositions.keys()]) if (!known.has(id)) pendingPositions.delete(id)
  if (known.size === 0 || interrupted === 'grow') return growGraph()
  placed.value = known
  if (interrupted === 'adjust') return adjustGraph()
  queuePositionSave()

  const input = inputOf(next)
  const fresh = placeNew(input.ids, input.links, known, layoutRound)
  if (fresh.size === 0) return arrange()
  // The new nodes find their place with their neighbours. The rest stays where the user knows it.
  const neighbors = neighborMap(input.links)
  const moving = new Set([...fresh.keys()].flatMap((id) => [id, ...(neighbors.get(id) ?? [])]))
  mode = 'settle'
  layout.start({ ...input, at: new Map([...known, ...fresh]), alpha: WARM, held: (id) => !moving.has(id), hidden: true })
}

const sameNodes = (a: GraphNode[], b: GraphNode[]) => a.length === b.length && a.every((node, i) => node.id === b[i].id)

/** Lays out what the filters leave, without the hidden nodes, or puts every node back in its stored place. */
function arrange() {
  arranged = base.value.nodes
  if (layout.running.value && ofWhole()) {
    // The whole graph comes first: this one starts from it, and `rest` comes back here.
    if (hidesSome.value || apart.value) layout.finish()
    return
  }
  layout.stop()
  if (!hidesSome.value || arranged.length === 0) {
    if (apart.value) canvas.value?.slideNext(entrance === 'fit')
    entrance = 'ease'
    apartBase = new Map()
    apart.value = hidesSome.value ? new Map() : null
    return
  }
  mode = 'apart'
  layout.start({ ...inputOf({ nodes: arranged, edges: graph.value!.edges }), at: placed.value, alpha: WARM, hidden: true })
}

const arrangeSoon = debounce(() => {
  if (closed || sameNodes(arranged, base.value.nodes)) return
  if (entrance === 'ease') entrance = 'fit'
  arrange()
}, FILTER_ARRANGE_MS)
watch(() => base.value.nodes, () => arrangeSoon.call())

/** The selection can bring in nodes. They find a place around what is there, and nothing else moves. */
function placeExtras() {
  if (!apart.value || !sameNodes(arranged, base.value.nodes)) return
  if (layout.running.value && (ofWhole() || mode === 'apart')) return
  if (layout.running.value && mode === 'apart-drag') keepBase()
  layout.stop()
  const input = inputOf({ nodes: visible.value.nodes, edges: graph.value!.edges })
  if (input.ids.length === apartBase.size) return
  // The selected node first, so that its neighbors start around it.
  const known = new Map(apartBase)
  for (const ids of [input.ids.filter((id) => id === selectedId.value), input.ids]) {
    for (const [id, at] of placeNew(ids, input.links, known, layoutRound)) known.set(id, at)
  }
  mode = 'extras'
  layout.start({ ...input, at: known, alpha: WARM, held: (id) => apartBase.has(id), hidden: true })
}
watch(() => visible.value.nodes, (now, before) => !sameNodes(now, before) && placeExtras())

/** What a drag did to the filtered graph lasts until the filters change. */
function keepBase() {
  for (const id of apartBase.keys()) apartBase.set(id, apart.value!.get(id)!)
}

function restApart(at: Map<string, Point>) {
  if (mode === 'apart-drag') {
    apart.value = new Map([...apart.value!, ...at])
    return keepBase()
  }
  if (mode === 'apart') apartBase = at
  const opens = entrance === 'open' || entrance === 'open-fit'
  if (!opens) canvas.value?.slideNext(entrance === 'fit')
  else if (entrance === 'open-fit') void nextTick(() => canvas.value?.fit(false))
  entrance = 'ease'
  apart.value = new Map([...apartBase, ...at])
  if (mode === 'apart') placeExtras()
  const id = centreNext
  if (id === null || !apart.value.has(id)) return
  centreNext = null
  void nextTick(() => canvas.value?.centerOn(id))
}

function showTypes(list: { entryType: EntryType }[]) {
  types.value = new Map(list.map((item) => [item.entryType.id, item.entryType]))
}

async function load() {
  loading.value = true
  failed.value = false
  try {
    await graphLeft()
    const [data, stored, savedSettings, typeList] = await Promise.all([
      getGraphData(),
      getGraphPositions(),
      getGraphSettings(),
      listTypes(),
    ])
    if (closed) return
    settings.value = savedSettings
    showTypes(typeList)
    // Set before the nodes arrive, so a big graph is drawn once and not twice.
    const lastView = stored.length > 0 ? parseViewport(localStorage.getItem(viewKey())) : null
    if (lastView) canvas.value?.setView(lastView)
    saved = new Map(stored.map((p) => [p.entryId, { x: p.x, y: p.y }]))
    placed.value = new Map(saved)
    apart.value = null
    entrance = lastView ? 'open' : 'open-fit'
    applyGraph(data)
    // Nothing is drawn until the filtered graph has its own places.
    if (hidesSome.value) apart.value = new Map()
    else entrance = 'ease'
    await nextTick()
    if (!lastView && mode !== 'grow' && !hidesSome.value) canvas.value?.fit(false)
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
    if (data.version !== graph.value.version) applyGraph(data)
  } catch (error) {
    toast.pushError(error)
  }
}

usePageReload(async () => {
  const [data, list] = await Promise.all([getGraphData(), listTypes()])
  showTypes(list)
  applyGraph(data)
})

const savePositions = debounce(flushPositions, POSITION_SAVE_MS)

/** Zoom and pan are kept per project on this machine, so the graph opens where it was left. */
const viewKey = () => `novelink.graph.view.${session.info?.id ?? ''}`
const saveView = debounce((view: Viewport) => localStorage.setItem(viewKey(), JSON.stringify(view)), VIEW_SAVE_MS)

/** Queues every position that differs from the stored one. */
function queuePositionSave() {
  for (const [id, { x, y }] of placed.value) {
    if (saved.get(id)?.x === x && saved.get(id)?.y === y) continue
    saved.set(id, { x, y })
    pendingPositions.set(id, { entryId: id, x, y, pinned: false })
  }
  if (pendingPositions.size > 0) savePositions.call()
}

function flushPositions() {
  if (pendingPositions.size === 0) return
  const batch = [...pendingPositions.values()]
  pendingPositions.clear()
  setGraphPositions(batch).catch((error) => toast.pushError(error))
}

/** A drag that was refused has no end either. */
let dragTaken = false

/** The dragged node pulls the visible nodes along. */
function onDrag(id: string, at: Point) {
  // A new place for every visible node is on its way.
  if (!sameNodes(arranged, base.value.nodes) || (apart.value && layout.running.value && mode !== 'apart-drag')) return
  dragTaken = true
  ;(apart.value ?? placed.value).set(id, at)
  // Without motion the others follow at once, when the node is let go.
  if (prefersReducedMotion()) return
  if (!layout.running.value) startDrag(false)
  layout.drag(id, at)
}

function onDragEnd() {
  if (!dragTaken) return
  dragTaken = false
  if (prefersReducedMotion() && !layout.running.value) startDrag(true)
  // A first layout always runs to its end.
  else layout.release((mode === 'drag' || mode === 'apart-drag') && appearance.state.graphPerformance)
}

function startDrag(hidden: boolean) {
  mode = apart.value ? 'apart-drag' : 'drag'
  const nodes = apart.value ? visible.value.nodes : graph.value!.nodes
  layout.start({ ...inputOf({ nodes, edges: graph.value!.edges }), at: apart.value ?? placed.value, alpha: WARM, hidden })
}

async function relayout() {
  if (!graph.value) return
  layout.stop()
  pendingPositions.clear()
  saved.clear()
  layoutRound++
  try {
    await clearGraphPositions()
  } catch (error) {
    toast.pushError(error)
    return
  }
  entrance = 'fit'
  growGraph()
}

const adjustSoon = debounce(() => {
  if (!graph.value || graph.value.nodes.length === 0) return
  if (layout.running.value === 'shown' && ofWhole()) layout.setForces(settings.value.forces)
  else if (layout.running.value && mode === 'grow') growGraph()
  else adjustGraph()
}, SLIDER_ADJUST_MS)

const saveSettings = debounce(flushSettings, SETTINGS_SAVE_MS)

function changeSettings(patch: GraphSettingsPatch) {
  settings.value = {
    filters: { ...settings.value.filters, ...patch.filters },
    display: { ...settings.value.display, ...patch.display },
    forces: { ...settings.value.forces, ...patch.forces },
  }
  saveSettings.call()
  if (patch.forces) adjustSoon.call()
}

/** Sends the whole current settings, so a burst of changes becomes one write. */
function flushSettings() {
  const { filters, display, forces } = settings.value
  setGraphSettings({ filters, display, forces }).catch((error) => toast.pushError(error))
}

function resetAppearance() {
  const { display, forces } = GRAPH_SETTINGS_DEFAULTS
  // New forces move every node, so they are only sent when they are new.
  const moved = Object.entries(forces).some(([key, value]) => settings.value.forces[key as keyof typeof forces] !== value)
  changeSettings({ display: { ...display }, ...(moved ? { forces: { ...forces } } : {}) })
}

/** Selects an entry from one of the lists and pans the canvas to it. */
async function selectFromList(id: string) {
  selectedId.value = id
  // The selection can bring in the node that it asks for.
  await nextTick()
  centreNext = (apart.value ?? placed.value).has(id) ? null : id
  if (centreNext === null) canvas.value?.centerOn(id)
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

onMounted(() => {
  void load()
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('focus', refreshIfChanged)
})

onBeforeUnmount(() => {
  closed = true
  closedProject = session.info?.id
  savePositions.flush()
  saveView.flush()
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
          :degrees="degrees"
          :display="settings.display"
          :still="appearance.state.graphPerformance"
          @select="selectedId = $event"
          @drag="onDrag"
          @drag-end="onDragEnd"
          @view-change="saveView.call($event)"
        />

        <p v-if="caption" class="graph-stage__caption">{{ caption }}</p>
        <p v-if="notice" class="nl-glass nl-glass--tip graph-stage__notice" role="status">
          {{ notice }}
          <button v-if="failed" type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="load">
            {{ label('重試', 'Retry') }}
          </button>
        </p>
      </div>

    </div>

    <Teleport defer to="#shell-sidebar">
      <GraphSidebar
        :settings="settings"
        :filters="filters"
        :rare-below="rareBelow"
        :types="typeRows"
        :kinds="kindRows"
        :rows="directoryRows"
        :selected-id="selectedId"
        :zoom-percent="zoomPercent"
        @select="selectFromList"
        @change="changeSettings"
        @relayout="relayout"
        @reset="resetAppearance"
        @zoom-by="canvas?.zoomBy($event)"
        @fit="canvas?.fit()"
      />
    </Teleport>

    <Teleport defer to="#shell-inspector">
      <GraphInspector
        :node="inspector?.target ?? null"
        :connections="inspector?.connections ?? []"
        :focus="focus"
        :hops="hops"
        @open="openEntry"
        @add-relation="addRelation"
        @select="selectFromList"
        @update:focus="focus = $event"
        @update:hops="hops = $event"
      />
    </Teleport>

  </main>
</template>

<style scoped>
.graph-page {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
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

.graph-stage__notice {
  position: absolute;
  top: 12px;
  right: 12px;
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: var(--radius-md);
  font-size: 12px;
}

/* Written on the canvas, which goes on under it and still takes the pointer. */
.graph-stage__caption {
  position: absolute;
  bottom: 8px;
  left: 12px;
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
  pointer-events: none;
}
</style>
