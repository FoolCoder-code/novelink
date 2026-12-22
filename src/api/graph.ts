import { call } from './ipc'
import { recordSaved } from '@/stores/saveStamp'
import type { EntrySource } from './world'

export interface GraphNode {
  id: string
  name: string
  handle: string
  typeId: string
  source: EntrySource
  hasImage: boolean
}

export interface GraphEdge {
  id: string
  sourceId: string
  targetId: string
  kind: string
  bidirectional: boolean
  /** False when the relation's alias values are off. The graph hides these edges unless asked. */
  aliasesEnabled: boolean
}

/** Equal versions mean the cached nodes and edges are still current. */
export interface GraphData {
  version: string
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export interface GraphPosition {
  entryId: string
  x: number
  y: number
  pinned: boolean
}

export interface GraphFilters {
  showOrphans: boolean
  typeIds: string[]
  relationKinds: string[]
  search: string
  showAliasOff: boolean
  /** Shows only entries of this type, and what the selected entry is related to. */
  mainTypeId: string | null
  /** Hides rare relation kinds: those below the user's `rareMin` or below a minimum that follows from the graph, or all but the `rareTop` percent used most. */
  rareKinds: 'off' | 'auto' | 'fixed' | 'top'
  rareMin: number
  rareTop: number
}

export interface GraphDisplay {
  arrows: boolean
  edgeLabels: boolean
  labelFadeThreshold: number
  nodeSize: number
  linkWidth: number
  showImages: boolean
}

export interface GraphForces {
  centerStrength: number
  repelStrength: number
  linkStrength: number
  linkDistance: number
}

export interface GraphSettings {
  filters: GraphFilters
  display: GraphDisplay
  forces: GraphForces
}

/** Each group takes only the fields it names. Missing groups stay as they are. */
export interface GraphSettingsPatch {
  filters?: Partial<GraphFilters>
  display?: Partial<GraphDisplay>
  forces?: Partial<GraphForces>
}

/** Mirrors the defaults in `src-tauri/src/db/graph_settings.rs`. */
export const GRAPH_SETTINGS_DEFAULTS: GraphSettings = {
  filters: { showOrphans: true, typeIds: [], relationKinds: [], search: '', showAliasOff: false, mainTypeId: null, rareKinds: 'off', rareMin: 3, rareTop: 50 },
  display: {
    arrows: true,
    edgeLabels: true,
    labelFadeThreshold: 0.5,
    nodeSize: 1,
    linkWidth: 1,
    showImages: false,
  },
  forces: { centerStrength: 0.52, repelStrength: 10, linkStrength: 1, linkDistance: 250 },
}

export function getGraphData(): Promise<GraphData> {
  return call<GraphData>('graph_data')
}

export function getGraphPositions(): Promise<GraphPosition[]> {
  return call<GraphPosition[]>('graph_positions_get')
}

export function setGraphPositions(positions: GraphPosition[]): Promise<void> {
  return recordSaved(call<void>('graph_positions_set', { positions }))
}

export function clearGraphPositions(): Promise<void> {
  return recordSaved(call<void>('graph_positions_clear'))
}

export function getGraphSettings(): Promise<GraphSettings> {
  return call<GraphSettings>('graph_settings_get')
}

export function setGraphSettings(patch: GraphSettingsPatch): Promise<GraphSettings> {
  return recordSaved(call<GraphSettings>('graph_settings_set', { patch }))
}
