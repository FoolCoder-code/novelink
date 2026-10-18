<script setup lang="ts">
import { computed } from 'vue'
import { RefreshCw } from 'lucide-vue-next'
import type { GraphSettings, GraphSettingsPatch } from '@/api/graph'
import EntityShape from '@/components/db/EntityShape.vue'
import { useLabel } from '@/i18n/label'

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
  settings: GraphSettings
  types: TypeRow[]
  kinds: KindRow[]
  showAliasesOff: boolean
}>()

const emit = defineEmits<{
  change: [patch: GraphSettingsPatch]
  aliasesOff: [shown: boolean]
  relayout: []
  reset: []
}>()

const label = useLabel()

const displaySliders = computed(() => [
  { key: 'labelFadeThreshold', label: label('標籤淡出', 'Label fade'), min: 0, max: 1, step: 0.05 },
  { key: 'nodeSize', label: label('節點大小', 'Node size'), min: 0.5, max: 2, step: 0.1 },
  { key: 'linkWidth', label: label('連接線寬度', 'Link width'), min: 0.5, max: 3, step: 0.1 },
] as const)

const forceSliders = computed(() => [
  { key: 'centerStrength', label: label('節點集中', 'Center'), min: 0, max: 1, step: 0.02 },
  { key: 'repelStrength', label: label('節點互斥', 'Repel'), min: 0, max: 50, step: 1 },
  { key: 'linkStrength', label: label('連結強度', 'Link strength'), min: 0, max: 2, step: 0.05 },
  { key: 'linkDistance', label: label('連線距離', 'Link distance'), min: 50, max: 500, step: 10 },
] as const)

/** `list` holds hidden ids, so showing an item removes it from the list. */
function hiddenAfter(list: string[], id: string, shown: boolean): string[] {
  return shown ? list.filter((item) => item !== id) : [...list, id]
}

function setType(id: string, shown: boolean) {
  emit('change', { filters: { typeIds: hiddenAfter(props.settings.filters.typeIds, id, shown) } })
}

function setKind(kind: string, shown: boolean) {
  emit('change', { filters: { relationKinds: hiddenAfter(props.settings.filters.relationKinds, kind, shown) } })
}

function setFilter<K extends keyof GraphSettings['filters']>(key: K, value: GraphSettings['filters'][K]) {
  emit('change', { filters: { [key]: value } } as GraphSettingsPatch)
}

function setDisplay<K extends keyof GraphSettings['display']>(key: K, value: GraphSettings['display'][K]) {
  emit('change', { display: { [key]: value } } as GraphSettingsPatch)
}

function setForce(key: keyof GraphSettings['forces'], value: number) {
  emit('change', { forces: { [key]: value } } as GraphSettingsPatch)
}

function numberOf(event: Event): number {
  return Number((event.target as HTMLInputElement).value)
}
</script>

<template>
  <div class="graph-card" role="region" :aria-label="label('視圖選項', 'View options')" tabindex="0">
    <details class="graph-card__section" open>
      <summary>{{ label('過濾', 'Filters') }}</summary>
      <h3 class="graph-card__sub">{{ label('顯示類型', 'Types') }}</h3>
      <ul class="graph-card__list">
        <li v-for="type in types" :key="type.id">
          <label class="graph-card__row">
            <input
              type="checkbox"
              :checked="!settings.filters.typeIds.includes(type.id)"
              @change="setType(type.id, ($event.target as HTMLInputElement).checked)"
            />
            <EntityShape :shape="type.shape" :color="type.color" />
            <span class="graph-card__name" :title="type.name">{{ type.name }}</span>
            <span class="graph-card__count">{{ type.count }}</span>
          </label>
        </li>
      </ul>
      <template v-if="kinds.length > 0">
        <h3 class="graph-card__sub">{{ label('關係類型', 'Relations') }}</h3>
        <ul class="graph-card__list">
          <li v-for="item in kinds" :key="item.kind">
            <label class="graph-card__row">
              <input
                type="checkbox"
                :checked="!settings.filters.relationKinds.includes(item.kind)"
                @change="setKind(item.kind, ($event.target as HTMLInputElement).checked)"
              />
              <span class="graph-card__name" :title="item.kind">{{ item.kind }}</span>
              <span class="graph-card__count">{{ item.count }}</span>
            </label>
          </li>
        </ul>
      </template>
      <label class="graph-card__field">
        <span class="nl-label">{{ label('搜尋', 'Search') }}</span>
        <input
          type="search"
          class="nl-field graph-card__search"
          :value="settings.filters.search"
          @input="setFilter('search', ($event.target as HTMLInputElement).value)"
        />
      </label>
      <label class="graph-card__row">
        <input
          type="checkbox"
          :checked="settings.filters.showOrphans"
          @change="setFilter('showOrphans', ($event.target as HTMLInputElement).checked)"
        />
        <span class="graph-card__name">{{ label('顯示孤立條目', 'Show orphans') }}</span>
      </label>
      <label class="graph-card__row">
        <input
          type="checkbox"
          data-testid="aliases-off"
          :checked="showAliasesOff"
          @change="emit('aliasesOff', ($event.target as HTMLInputElement).checked)"
        />
        <span class="graph-card__name">{{ label('顯示停用稱呼的關係', 'Show relations with aliases off') }}</span>
      </label>
    </details>

    <details class="graph-card__section">
      <summary>{{ label('外觀', 'Display') }}</summary>
      <label class="graph-card__row">
        <input
          type="checkbox"
          :checked="settings.display.arrows"
          @change="setDisplay('arrows', ($event.target as HTMLInputElement).checked)"
        />
        <span class="graph-card__name">{{ label('方向箭頭', 'Arrows') }}</span>
      </label>
      <label class="graph-card__row">
        <input
          type="checkbox"
          :checked="settings.display.edgeLabels"
          @change="setDisplay('edgeLabels', ($event.target as HTMLInputElement).checked)"
        />
        <span class="graph-card__name">{{ label('顯示關係標籤', 'Edge labels') }}</span>
      </label>
      <label class="graph-card__row">
        <input
          type="checkbox"
          :checked="settings.display.showImages"
          @change="setDisplay('showImages', ($event.target as HTMLInputElement).checked)"
        />
        <span class="graph-card__name">{{ label('顯示圖片', 'Show images') }}</span>
      </label>
      <label v-for="slider in displaySliders" :key="slider.key" class="graph-card__field">
        <span class="graph-card__caption">
          <span class="graph-card__caption-label" :title="slider.label">{{ slider.label }}</span>
          <span class="graph-card__value">{{ settings.display[slider.key] }}</span>
        </span>
        <input
          type="range"
          :min="slider.min"
          :max="slider.max"
          :step="slider.step"
          :value="settings.display[slider.key]"
          @input="setDisplay(slider.key, numberOf($event))"
        />
      </label>
    </details>

    <details class="graph-card__section">
      <summary>{{ label('強度', 'Forces') }}</summary>
      <label v-for="slider in forceSliders" :key="slider.key" class="graph-card__field">
        <span class="graph-card__caption">
          <span class="graph-card__caption-label" :title="slider.label">{{ slider.label }}</span>
          <span class="graph-card__value">{{ settings.forces[slider.key] }}</span>
        </span>
        <input
          type="range"
          :min="slider.min"
          :max="slider.max"
          :step="slider.step"
          :value="settings.forces[slider.key]"
          @input="setForce(slider.key, numberOf($event))"
        />
      </label>
      <div class="graph-card__actions">
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="emit('reset')">
          {{ label('恢復預設', 'Reset') }}
        </button>
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="emit('relayout')">
          <RefreshCw :size="14" aria-hidden="true" />
          {{ label('重新排版', 'Re-layout') }}
        </button>
      </div>
    </details>
  </div>
</template>

<style scoped>
/* Shrinks inside the dock's column, so it never reaches the zoom controls. */
/* Scrolls vertically only; every child must fit the 240px width. */
.graph-card {
  flex: 0 1 auto;
  min-height: 0;
  width: 240px;
  max-height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 12px 14px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 12px;
  color: var(--ink);
}

.graph-card__section + .graph-card__section {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}

.graph-card__section summary {
  cursor: pointer;
  font-weight: 600;
  font-size: 13px;
  margin-bottom: 6px;
}

.graph-card__sub {
  margin: 8px 0 4px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
}

.graph-card__list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.graph-card__list li {
  min-width: 0;
}

.graph-card__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 0;
  cursor: pointer;
}

.graph-card__row input {
  flex: none;
  margin: 0;
}

.graph-card__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-card__count {
  flex: none;
  min-width: 2.5ch;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-muted);
  text-align: right;
  white-space: nowrap;
}

.graph-card__value {
  flex: none;
  padding-left: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--ink-muted);
  text-align: right;
}

.graph-card__field {
  display: block;
  max-width: 100%;
  margin: 6px 0;
}

.graph-card__search {
  display: block;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  margin-top: 4px;
}

.graph-card__field input[type='range'] {
  width: 100%;
  min-width: 0;
}

.graph-card__caption {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  min-width: 0;
}

.graph-card__caption-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.graph-card__actions .nl-btn {
  max-width: 100%;
  height: auto;
  white-space: normal;
  text-align: center;
}
</style>
