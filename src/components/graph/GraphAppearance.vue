<script setup lang="ts">
import { computed } from 'vue'
import { RefreshCw } from 'lucide-vue-next'
import type { GraphSettings, GraphSettingsPatch } from '@/api/graph'
import { useLabel } from '@/i18n/label'

/** How the graph looks: what is drawn, and the forces that spread it. */
const props = defineProps<{ settings: GraphSettings }>()

const emit = defineEmits<{
  change: [patch: GraphSettingsPatch]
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
  { key: 'repelStrength', label: label('節點互斥', 'Repel'), min: 0, max: 20, step: 0.5 },
  { key: 'linkStrength', label: label('連結強度', 'Link strength'), min: 0, max: 1, step: 0.02 },
  { key: 'linkDistance', label: label('連線距離', 'Link distance'), min: 30, max: 500, step: 10 },
] as const)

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
  <div class="graph-look nl-scroll">
    <section>
      <label class="graph-look__row">
        <input
          type="checkbox"
          :checked="settings.display.arrows"
          @change="setDisplay('arrows', ($event.target as HTMLInputElement).checked)"
        />
        <span class="graph-look__name">{{ label('方向箭頭', 'Arrows') }}</span>
      </label>
      <label class="graph-look__row">
        <input
          type="checkbox"
          :checked="settings.display.edgeLabels"
          @change="setDisplay('edgeLabels', ($event.target as HTMLInputElement).checked)"
        />
        <span class="graph-look__name">{{ label('顯示關係標籤', 'Edge labels') }}</span>
      </label>
      <label class="graph-look__row">
        <input
          type="checkbox"
          :checked="settings.display.showImages"
          @change="setDisplay('showImages', ($event.target as HTMLInputElement).checked)"
        />
        <span class="graph-look__name">{{ label('顯示圖片', 'Show images') }}</span>
      </label>
      <label v-for="slider in displaySliders" :key="slider.key" class="graph-look__field">
        <span class="graph-look__caption">
          <span class="graph-look__caption-label" :title="slider.label">{{ slider.label }}</span>
          <span class="graph-look__value">{{ settings.display[slider.key] }}</span>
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
    </section>

    <section>
      <h3 class="graph-look__sub">{{ label('強度', 'Forces') }}</h3>
      <label v-for="slider in forceSliders" :key="slider.key" class="graph-look__field">
        <span class="graph-look__caption">
          <span class="graph-look__caption-label" :title="slider.label">{{ slider.label }}</span>
          <span class="graph-look__value">{{ settings.forces[slider.key] }}</span>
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
      <div class="graph-look__actions">
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="emit('reset')">
          {{ label('恢復預設', 'Reset') }}
        </button>
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" @click="emit('relayout')">
          <RefreshCw :size="14" aria-hidden="true" />
          {{ label('重新排版', 'Re-layout') }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.graph-look {
  flex: 1;
  min-width: 0;
  min-height: 0;
  /* The bar stands in the margin of the sidebar. */
  margin-right: -12px;
  padding-right: 2px;
  font-size: 12px;
  color: var(--ink);
}

.graph-look__sub {
  margin: 16px 0 4px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
}

.graph-look__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 0;
  cursor: pointer;
}

.graph-look__row input {
  flex: none;
  margin: 0;
}

.graph-look__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-look__value {
  flex: none;
  padding-left: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--ink-muted);
  text-align: right;
}

.graph-look__field {
  display: block;
  max-width: 100%;
  margin: 6px 0;
}

.graph-look__field input[type='range'] {
  margin: 0;
  width: 100%;
  min-width: 0;
}

.graph-look__caption {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  min-width: 0;
}

.graph-look__caption-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-look__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.graph-look__actions .nl-btn {
  max-width: 100%;
  height: auto;
  white-space: normal;
  text-align: center;
}
</style>
