<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import EntityShape from '@/components/db/EntityShape.vue'
import GraphConnections from '@/components/graph/GraphConnections.vue'
import type { Connection } from '@/graph/connections'

export interface InspectorTarget {
  id: string
  name: string
  handle: string
  typeName: string
  shape: string
  color: string
}

defineProps<{
  node: InspectorTarget | null
  connections: Connection[]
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
</script>

<template>
  <section class="graph-inspector" :aria-label="label('檢視器', 'Inspector')">
    <p v-if="!node" class="graph-inspector__empty">{{ label('選取一個節點', 'Select a node') }}</p>

    <template v-else>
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

      <GraphConnections :connections="connections" @select="emit('select', $event)" />

      <footer class="graph-inspector__actions">
        <button type="button" class="nl-btn nl-btn--primary" @click="emit('open')">
          {{ label('在設定庫開啟', 'Open') }}
        </button>
        <button type="button" class="nl-btn nl-btn--secondary" @click="emit('addRelation')">
          {{ label('新增關係', 'Add relation') }}
        </button>
      </footer>
    </template>
  </section>
</template>

<style scoped>
.graph-inspector {
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  color: var(--ink);
  overflow-x: hidden;
  overflow-y: auto;
}

.graph-inspector__empty {
  margin: 0;
  font-size: 13px;
  color: var(--ink-muted);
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

.graph-inspector__actions {
  margin-top: auto;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
