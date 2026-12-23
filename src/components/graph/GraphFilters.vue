<script setup lang="ts">
import { compareNames, nameFinder } from '@/utils/names'
import { computed, reactive, ref, watch } from 'vue'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import { GRAPH_SETTINGS_DEFAULTS, type GraphFilters } from '@/api/graph'
import EntityShape from '@/components/db/EntityShape.vue'
import SegControl from '@/components/db/slots-designer/SegControl.vue'
import ViewBar from '@/components/db/ViewBar.vue'
import { activeFilters } from '@/graph/filter'
import { useLabel } from '@/i18n/label'
import TypeSelect from './TypeSelect.vue'

export interface TypeRow {
  id: string
  name: string
  color: string
  shape: string
  count: number
}

export interface KindRow {
  kind: string
  count: number
}

const props = defineProps<{
  filters: GraphFilters
  types: TypeRow[]
  kinds: KindRow[]
  /** Kinds with fewer relations than this are hidden by themselves. 0 hides none. */
  rareBelow: number
}>()
const emit = defineEmits<{ change: [patch: Partial<GraphFilters>] }>()

const label = useLabel()

type Section = 'types' | 'kinds'
type Sort = 'count' | 'name'
interface Row {
  id: string
  name: string
  count: number
  color?: string
  shape?: string
  /** Hidden for being rare, whatever its checkbox says. */
  rare: boolean
}

/** How the lists are shown is kept per machine. The filters themselves belong to the project. */
const PANEL_KEY = 'novelink.graph.filterPanel'
function readPanel(): { sort: Record<Section, Sort>; closed: Section[] } {
  try {
    const saved = JSON.parse(localStorage.getItem(PANEL_KEY) ?? '{}') as { sort?: Partial<Record<Section, unknown>>; closed?: unknown }
    const closed = Array.isArray(saved.closed) ? saved.closed.filter((s): s is Section => s === 'types' || s === 'kinds') : []
    const sort = (key: Section): Sort => (saved.sort?.[key] === 'name' ? 'name' : 'count')
    return { sort: { types: sort('types'), kinds: sort('kinds') }, closed }
  } catch {
    // Unreadable value: use the defaults.
    return { sort: { types: 'count', kinds: 'count' }, closed: [] }
  }
}
const panel = reactive(readPanel())
watch(panel, () => localStorage.setItem(PANEL_KEY, JSON.stringify(panel)), { deep: true })

const find = ref('')
const sortOptions = computed(() => [
  { value: 'count', label: label('數量', 'Count') },
  { value: 'name', label: label('名稱', 'Name') },
])

function arrange(key: Section, rows: Row[]): Row[] {
  const found = nameFinder(find.value)
  const byName = (a: Row, b: Row) => compareNames(a.name, b.name)
  return rows.filter((row) => found(row.name)).sort(panel.sort[key] === 'name' ? byName : (a, b) => b.count - a.count || byName(a, b))
}

const sections = computed(() => [
  {
    key: 'types' as const,
    title: label('節點類型', 'Entry types'),
    /** A main type decides alone which types are shown. */
    locked: props.filters.mainTypeId !== null,
    hidden: props.filters.typeIds,
    rows: arrange('types', props.types.map((type) => ({ ...type, rare: false }))),
  },
  {
    key: 'kinds' as const,
    title: label('關係類型', 'Relation kinds'),
    locked: false,
    hidden: props.filters.relationKinds,
    rows: arrange('kinds', props.kinds.map(({ kind, count }) => ({ id: kind, name: kind, count, rare: count < props.rareBelow }))),
  },
])

/**
 * A main type decides alone which types are shown, so their list folds by itself. It can be opened to look at.
 * What the user folded before is not touched and holds again without a main type.
 */
const typesPeeked = ref(false)
watch(() => props.filters.mainTypeId !== null, () => (typesPeeked.value = false))
const foldsItself = (key: Section) => key === 'types' && props.filters.mainTypeId !== null

/** Matches show even inside a closed section. */
const isOpen = (key: Section) => find.value.trim() !== '' || (foldsItself(key) ? typesPeeked.value : !panel.closed.includes(key))

function toggleSection(key: Section) {
  if (foldsItself(key)) typesPeeked.value = !typesPeeked.value
  else panel.closed = panel.closed.includes(key) ? panel.closed.filter((other) => other !== key) : [...panel.closed, key]
}

/** Shows or hides the given items and leaves the others as they are. */
function setShown(key: Section, ids: string[], shown: boolean) {
  const before = key === 'types' ? props.filters.typeIds : props.filters.relationKinds
  const rest = before.filter((id) => !ids.includes(id))
  const next = shown ? rest : [...rest, ...ids]
  emit('change', key === 'types' ? { typeIds: next } : { relationKinds: next })
}

const checkedCount = (section: { hidden: string[]; rows: Row[] }) => section.rows.filter((row) => !section.hidden.includes(row.id)).length
/** What really shows, after the main type and the rare kinds had their say. */
function shownCount(section: { locked: boolean; hidden: string[]; rows: Row[] }): number {
  return section.rows.filter((row) => (section.locked ? row.id === props.filters.mainTypeId : !row.rare && !section.hidden.includes(row.id))).length
}

const rareModes = computed(() => [
  { value: 'off', label: label('關閉', 'Off') },
  { value: 'auto', label: label('自動', 'Auto') },
  { value: 'fixed', label: label('固定', 'Fixed') },
  { value: 'top', label: label('比例', 'Share') },
])
function setRare(key: 'rareMin' | 'rareTop', max: number, event: Event) {
  const input = event.target as HTMLInputElement
  const value = Math.round(Number(input.value))
  if (Number.isFinite(value) && value >= 1 && value <= max) emit('change', { [key]: value })
  else input.value = String(props.filters[key])
}

const active = computed(() => activeFilters(props.filters))
function reset() {
  // Showing relations with aliases off holds nothing back, so it stays as it is.
  emit('change', { ...GRAPH_SETTINGS_DEFAULTS.filters, showAliasOff: props.filters.showAliasOff, rareMin: props.filters.rareMin, rareTop: props.filters.rareTop })
}

const checked = (event: Event) => (event.target as HTMLInputElement).checked
const valueOf = (event: Event) => (event.target as HTMLInputElement | HTMLSelectElement).value
</script>

<template>
  <div class="graph-filters nl-scroll">
    <div class="graph-filters__pinned">
      <div class="graph-filters__field">
        <span class="nl-label">{{ label('主要顯示類型', 'Main type') }}</span>
        <TypeSelect :model-value="filters.mainTypeId" :types="types" :label="label('主要顯示類型', 'Main type')" @update:model-value="emit('change', { mainTypeId: $event })" />
      </div>
      <label class="graph-filters__field">
        <span class="nl-label">{{ label('只顯示名稱含有', 'Only names with') }}</span>
        <input type="search" class="nl-input graph-filters__input" data-testid="name-filter" :value="filters.search" @input="emit('change', { search: valueOf($event) })" />
      </label>
      <label class="graph-filters__row">
        <input type="checkbox" data-testid="orphans" :checked="filters.showOrphans" @change="emit('change', { showOrphans: checked($event) })" />
        <span class="graph-filters__name">{{ label('顯示孤立條目', 'Show orphans') }}</span>
      </label>
      <label class="graph-filters__row">
        <input type="checkbox" data-testid="aliases-off" :checked="filters.showAliasOff" @change="emit('change', { showAliasOff: checked($event) })" />
        <span class="graph-filters__name">{{ label('顯示停用別名的關係', 'Show relations with aliases off') }}</span>
      </label>
      <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm graph-filters__reset" :disabled="active === 0" @click="reset">
        {{ label('重置過濾', 'Reset filters') }}
      </button>
    </div>

    <div class="graph-filters__lists nl-scroll">
      <input
        v-model="find"
        type="search"
        class="nl-input graph-filters__input"
        data-testid="find"
        :placeholder="label('尋找類型或關係', 'Find a type or kind')"
        :aria-label="label('尋找類型或關係', 'Find a type or kind')"
      />

      <section v-for="section in sections" :key="section.key" class="graph-filters__section">
        <div class="graph-filters__head">
          <button type="button" class="graph-filters__toggle" :aria-expanded="isOpen(section.key)" @click="toggleSection(section.key)">
            <component :is="isOpen(section.key) ? ChevronDown : ChevronRight" :size="14" aria-hidden="true" />
            <span class="graph-filters__name">{{ section.title }}</span>
          </button>
          <span class="graph-filters__count">{{ shownCount(section) }}/{{ section.rows.length }}</span>
          <input
            type="checkbox"
            :aria-label="label(`${section.title}：全部顯示`, `${section.title}: show all`)"
            :title="label('全部顯示或隱藏', 'Show or hide all')"
            :checked="section.rows.length > 0 && checkedCount(section) === section.rows.length"
            :indeterminate="checkedCount(section) > 0 && checkedCount(section) < section.rows.length"
            :disabled="section.locked || section.rows.length === 0"
            @change="setShown(section.key, section.rows.map((row) => row.id), checked($event))"
          />
        </div>

        <template v-if="isOpen(section.key)">
          <ViewBar compact class="graph-filters__sort" :sort-options="sortOptions" :sort="panel.sort[section.key]" @update:sort="panel.sort[section.key] = $event as Sort" />
          <div v-if="section.key === 'kinds'" class="graph-filters__rare">
            <SegControl
              :label="label('隱藏少見的關係', 'Hide rare kinds')"
              :title="label('隱藏少見的關係', 'Hide rare kinds')"
              :items="rareModes"
              :model-value="filters.rareKinds"
              @update:model-value="emit('change', { rareKinds: $event as GraphFilters['rareKinds'] })"
            />
            <label v-if="filters.rareKinds === 'fixed'" class="graph-filters__row">
              <span>{{ label('最少', 'At least') }}</span>
              <input type="number" class="nl-input graph-filters__min" min="1" max="10000" data-testid="rare-min" :value="filters.rareMin" @change="setRare('rareMin', 10_000, $event)" />
              <span>{{ label('條關係', 'relations') }}</span>
            </label>
            <label v-else-if="filters.rareKinds === 'top'" class="graph-filters__row">
              <span>{{ label('數量前', 'Top') }}</span>
              <input type="number" class="nl-input graph-filters__min" min="1" max="100" data-testid="rare-top" :value="filters.rareTop" @change="setRare('rareTop', 100, $event)" />
              <span>{{ label('% 的類型', '% of kinds') }}</span>
            </label>
          </div>
          <ul class="graph-filters__list">
            <li v-for="row in section.rows" :key="row.id">
              <label class="graph-filters__row nl-locked" :aria-disabled="section.locked || row.rare || undefined" :inert="section.locked || row.rare">
                <input type="checkbox" :checked="!section.hidden.includes(row.id)" @change="setShown(section.key, [row.id], checked($event))" />
                <EntityShape v-if="row.shape && row.color" :shape="row.shape" :color="row.color" />
                <span class="graph-filters__name" :title="row.name">{{ row.name }}</span>
                <span class="graph-filters__count">{{ row.count }}</span>
              </label>
            </li>
          </ul>
          <p v-if="section.rows.length === 0" class="graph-filters__hint">{{ label('沒有符合的項目', 'No matches') }}</p>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.graph-filters { display: flex; flex: 1; flex-direction: column; gap: var(--space-3); min-width: 0; min-height: 0; overflow: visible; font-size: 12px; color: var(--ink); }
.graph-filters__pinned { display: flex; flex: none; flex-direction: column; gap: var(--space-1); padding-bottom: var(--space-3); border-bottom: 1px solid var(--border); }
/* The bar stands in the margin of the sidebar. */
.graph-filters__lists { display: flex; flex: 1 1 0; flex-direction: column; gap: var(--space-2); min-height: 0; margin-right: -12px; padding-right: 2px; }
.graph-filters__lists > * { flex: none; }
/* Too low for a pinned part and a list of its own: all of it scrolls as one. */
@media (max-height: 760px) {
  .graph-filters { margin-right: -12px; padding-right: 2px; overflow-x: hidden; overflow-y: scroll; }
  .graph-filters > * { flex: none; }
  .graph-filters__lists { margin-right: 0; padding-right: 0; overflow: visible; }
}
.graph-filters__field { display: block; min-width: 0; margin-bottom: var(--space-1); }
.graph-filters__input { display: block; box-sizing: border-box; width: 100%; min-width: 0; margin-top: 4px; }
.graph-filters__row { display: flex; align-items: center; gap: var(--space-2); min-width: 0; padding: 3px 0; border-radius: var(--radius-sm); cursor: pointer; }
.graph-filters__row > input[type='checkbox'] { flex: none; margin: 0; }
.graph-filters__row[aria-disabled] > svg { opacity: 0.4; }
.graph-filters__name { flex: 1; min-width: 0; overflow: hidden; text-align: left; text-overflow: ellipsis; white-space: nowrap; }
.graph-filters__count { flex: none; min-width: 2.5ch; font-family: var(--font-mono); font-size: 11px; font-variant-numeric: tabular-nums; color: var(--ink-muted); text-align: right; white-space: nowrap; }
.graph-filters__reset { width: 100%; margin-top: var(--space-1); }
.graph-filters__hint { margin: 0; color: var(--ink-muted); line-height: 1.5; }
.graph-filters__head { display: flex; align-items: center; gap: var(--space-2); min-width: 0; height: 28px; }
.graph-filters__head > input { flex: none; margin: 0; }
.graph-filters__toggle { display: flex; flex: 1; align-items: center; gap: 4px; min-width: 0; height: 100%; padding: 0; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--ink); font: inherit; font-weight: 600; cursor: pointer; }
.graph-filters__toggle:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.graph-filters__rare { display: flex; flex-direction: column; gap: var(--space-1); margin-bottom: var(--space-2); }
/* Four in a row, or two rows when both languages are shown. */
.graph-filters__rare :deep(.nl-seg) { display: flex; flex-wrap: wrap; border-radius: var(--radius-lg); }
.graph-filters__rare :deep(.nl-seg__item) { flex: 1 0 auto; padding: 0 6px; }
.graph-filters__min { width: 72px; height: 28px; }
.graph-filters__sort { margin: 2px 0 var(--space-2); }
.graph-filters__list { margin: 0; padding: 0; list-style: none; }
.graph-filters__list li { min-width: 0; }
</style>
