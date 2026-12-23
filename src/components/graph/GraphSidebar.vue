<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Maximize, ZoomIn, ZoomOut } from 'lucide-vue-next'
import type { GraphFilters as Filters, GraphSettings, GraphSettingsPatch } from '@/api/graph'
import type { DirectoryRow } from '@/graph/directory'
import { activeFilters } from '@/graph/filter'
import { useLabel } from '@/i18n/label'
import SideTabs from '@/components/SideTabs.vue'
import GraphAppearance from './GraphAppearance.vue'
import GraphDirectory from './GraphDirectory.vue'
import GraphFilters, { type KindRow, type TypeRow } from './GraphFilters.vue'

const props = defineProps<{
  settings: GraphSettings
  /** The filters as they work: a main type that no longer exists counts as none. */
  filters: Filters
  rareBelow: number
  types: TypeRow[]
  kinds: KindRow[]
  rows: DirectoryRow[]
  selectedId: string | null
  zoomPercent: number
}>()

const emit = defineEmits<{
  select: [id: string]
  change: [patch: GraphSettingsPatch]
  relayout: []
  reset: []
  zoomBy: [factor: number]
  fit: []
}>()

const label = useLabel()

const TABS = ['directory', 'filters', 'display'] as const
type Tab = (typeof TABS)[number]

/** The open tab is kept per machine, so the sidebar looks the same the next time. */
const TAB_KEY = 'novelink.graph.tab'
const stored = localStorage.getItem(TAB_KEY)
/** The forces had a tab of their own before. */
const saved = stored === 'forces' ? 'display' : stored
const active = ref<Tab>(TABS.find((tab) => tab === saved) ?? 'directory')
watch(active, (tab) => localStorage.setItem(TAB_KEY, tab))

const names = computed<Record<Tab, string>>(() => ({
  directory: label('目錄', 'Entries'),
  filters: label('過濾', 'Filters'),
  display: label('外觀', 'Display'),
}))
const filterCount = computed(() => activeFilters(props.filters))

</script>

<template>
  <div class="graph-side">
    <h2 class="graph-side__title">{{ label('關係圖', 'Graph') }}</h2>
    <SideTabs
      v-model="active"
      :tabs="TABS.map((tab) => ({ id: tab, label: names[tab] }))"
      :label="label('關係圖側欄分頁', 'Graph sidebar tabs')"
      id-prefix="graph-tab"
      panel-id="graph-side-panel"
    >
      <template #badge="{ tab }">
        <span v-if="tab === 'filters' && filterCount > 0" class="graph-side__badge" :title="label(`${filterCount} 項過濾作用中`, `${filterCount} filters on`)">{{ filterCount }}</span>
      </template>
    </SideTabs>

    <div id="graph-side-panel" class="graph-side__panel" role="tabpanel" :aria-labelledby="`graph-tab-${active}`">
      <GraphDirectory v-if="active === 'directory'" :rows="rows" :types="types.map((type) => type.id)" :selected-id="selectedId" @select="emit('select', $event)" />
      <GraphFilters v-else-if="active === 'filters'" :filters="filters" :types="types" :kinds="kinds" :rare-below="rareBelow" @change="emit('change', { filters: $event })" />
      <GraphAppearance v-else :settings="settings" @change="emit('change', $event)" @relayout="emit('relayout')" @reset="emit('reset')" />
    </div>

    <div class="graph-side__zoom" role="group" :aria-label="label('縮放', 'Zoom')">
      <button type="button" class="nl-btn nl-btn--ghost nl-btn--sm" :aria-label="label('縮小', 'Zoom out')" @click="emit('zoomBy', 0.8)">
        <ZoomOut :size="16" aria-hidden="true" />
      </button>
      <span class="graph-side__percent" :title="label('縮放比例', 'Zoom level')">{{ zoomPercent }}%</span>
      <button type="button" class="nl-btn nl-btn--ghost nl-btn--sm" :aria-label="label('放大', 'Zoom in')" @click="emit('zoomBy', 1.25)">
        <ZoomIn :size="16" aria-hidden="true" />
      </button>
      <button type="button" class="nl-btn nl-btn--ghost nl-btn--sm" :aria-label="label('符合視窗', 'Fit')" @click="emit('fit')">
        <Maximize :size="16" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.graph-side { display: flex; flex-direction: column; gap: var(--space-3); box-sizing: border-box; height: 100%; min-height: 0; min-width: 0; padding: var(--space-3); }
.graph-side__title { margin: 0; font-size: 14px; font-weight: 600; color: var(--ink); }
.graph-side__badge { display: inline-block; min-width: 16px; margin-left: 2px; padding: 0 4px; box-sizing: border-box; border-radius: var(--radius-full); background: var(--accent-tint); color: var(--accent-text); font-family: var(--font-mono); font-size: 11px; line-height: 16px; text-align: center; }
.graph-side__panel { display: flex; flex: 1; flex-direction: column; min-height: 0; min-width: 0; margin: 0 calc(var(--space-3) * -1); padding: 0 var(--space-3); overflow: hidden; }
.graph-side__panel:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.graph-side__zoom { display: flex; flex: none; align-items: center; justify-content: space-between; gap: 2px; margin: 0 calc(var(--space-3) * -1); padding: var(--space-2) var(--space-3) 0; border-top: 1px solid var(--border); }
.graph-side__percent { min-width: 44px; text-align: center; font-family: var(--font-mono); font-size: 11px; font-variant-numeric: tabular-nums; color: var(--ink); }
</style>
