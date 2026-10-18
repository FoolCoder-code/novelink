<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import EntityShape from '@/components/db/EntityShape.vue'

export interface InspectorTarget {
  id: string
  name: string
  handle: string
  typeName: string
  shape: string
  color: string
}

/** `out` points from the selected entry to the other, `in` the reverse, `both` is two-way. */
export interface InspectorRelation {
  edgeId: string
  kind: string
  direction: 'out' | 'in' | 'both'
  other: InspectorTarget
}

interface RelationGroup {
  other: InspectorTarget
  rows: InspectorRelation[]
}

const props = defineProps<{
  node: InspectorTarget
  relations: InspectorRelation[]
  focus: boolean
  hops: number
}>()

const emit = defineEmits<{
  open: []
  addRelation: []
  select: [id: string]
  'update:focus': [value: boolean]
  'update:hops': [value: number]
}>()

const label = useLabel()

/** Relations to the same neighbor share one group, in the order they first appear. */
const groups = computed<RelationGroup[]>(() => {
  const byOther = new Map<string, RelationGroup>()
  for (const relation of props.relations) {
    const group = byOther.get(relation.other.id)
    if (group) group.rows.push(relation)
    else byOther.set(relation.other.id, { other: relation.other, rows: [relation] })
  }
  return [...byOther.values()]
})

const ARROWS = { out: '→', in: '←', both: '↔' } as const
</script>

<template>
  <aside class="graph-inspector" :aria-label="label('檢視器', 'Inspector')">
    <header class="graph-inspector__head">
      <EntityShape :shape="node.shape" :color="node.color" :size="22" />
      <div class="graph-inspector__title">
        <h2 :title="node.name">{{ node.name }}</h2>
        <p class="graph-inspector__caption" :title="`${node.typeName} @${node.handle}`">
          {{ node.typeName }} <span class="graph-inspector__handle">@{{ node.handle }}</span>
        </p>
      </div>
    </header>

    <div class="graph-inspector__focus">
      <button
        type="button"
        class="nl-btn nl-btn--secondary nl-btn--sm"
        :aria-pressed="focus"
        @click="emit('update:focus', !focus)"
      >
        {{ label('聚焦', 'Focus') }}
      </button>
      <label class="graph-inspector__hops">
        <span>{{ label('跳數', 'Hops') }}</span>
        <select
          class="nl-field"
          :value="hops"
          :disabled="!focus"
          @change="emit('update:hops', Number(($event.target as HTMLSelectElement).value))"
        >
          <option value="1">1</option>
          <option value="2">2</option>
        </select>
      </label>
    </div>

    <h3 class="graph-inspector__heading">
      {{ label('關係', 'Edges') }}
      <span class="graph-inspector__count">{{ relations.length }}</span>
    </h3>
    <ul class="graph-inspector__rows">
      <li v-for="group in groups" :key="group.other.id">
        <button
          v-if="group.rows.length === 1"
          type="button"
          class="graph-inspector__row"
          @click="emit('select', group.other.id)"
        >
          <span class="graph-inspector__kind" :title="group.rows[0].kind">{{ group.rows[0].kind }}</span>
          <EntityShape :shape="group.other.shape" :color="group.other.color" />
          <span class="graph-inspector__other" :title="group.other.name">{{ group.other.name }}</span>
        </button>
        <template v-else>
          <button type="button" class="graph-inspector__row graph-inspector__row--group" @click="emit('select', group.other.id)">
            <EntityShape :shape="group.other.shape" :color="group.other.color" />
            <span class="graph-inspector__other" :title="group.other.name">{{ group.other.name }}</span>
            <span class="graph-inspector__badge">{{ group.rows.length }}</span>
          </button>
          <ul class="graph-inspector__children">
            <li v-for="row in group.rows" :key="row.edgeId" class="graph-inspector__child">
              <span class="graph-inspector__kind" :title="row.kind">{{ row.kind }}</span>
              <span class="graph-inspector__arrow" :aria-label="row.direction">{{ ARROWS[row.direction] }}</span>
            </li>
          </ul>
        </template>
      </li>
    </ul>

    <footer class="graph-inspector__actions">
      <button type="button" class="nl-btn nl-btn--primary" @click="emit('open')">
        {{ label('在設定庫開啟', 'Open') }}
      </button>
      <button type="button" class="nl-btn nl-btn--secondary" @click="emit('addRelation')">
        {{ label('新增關係', 'Add relation') }}
      </button>
    </footer>
  </aside>
</template>

<style scoped>
.graph-inspector {
  width: 280px;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  background: var(--surface-2);
  border-left: 1px solid var(--border);
  color: var(--ink);
  overflow-x: hidden;
  overflow-y: auto;
}

.graph-inspector__head {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}

.graph-inspector__title {
  min-width: 0;
  flex: 1;
}

.graph-inspector__title h2 {
  margin: 0;
  font-size: 16px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-inspector__caption {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-inspector__handle {
  font-family: var(--font-mono);
  font-size: 11px;
}

.graph-inspector__focus {
  display: flex;
  align-items: center;
  gap: 8px;
}

.graph-inspector__hops {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.graph-inspector__hops span {
  white-space: nowrap;
}

.graph-inspector__hops select {
  width: 72px;
  min-width: 0;
  flex: none;
}

.graph-inspector__heading {
  margin: 4px 0 0;
  font-size: 13px;
}

.graph-inspector__count {
  margin-left: 6px;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-muted);
}

.graph-inspector__rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.graph-inspector__row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  background: var(--surface-1);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.graph-inspector__kind {
  width: 56px;
  flex: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--ink-muted);
}

.graph-inspector__other {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-inspector__row--group {
  justify-content: flex-start;
}

.graph-inspector__badge {
  flex: none;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent-tint);
  color: var(--accent-text);
  font-family: var(--font-mono);
  font-size: 11px;
}

.graph-inspector__children {
  list-style: none;
  margin: 4px 0 0 20px;
  padding: 0 0 0 10px;
  border-left: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.graph-inspector__child {
  display: flex;
  gap: 8px;
  font-size: 12px;
}

.graph-inspector__arrow {
  color: var(--ink-muted);
}

.graph-inspector__actions {
  margin-top: auto;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
