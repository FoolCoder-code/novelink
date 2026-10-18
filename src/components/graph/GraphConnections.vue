<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import EntityShape from '@/components/db/EntityShape.vue'
import ViewBar from '@/components/db/ViewBar.vue'
import { useLabel } from '@/i18n/label'
import {
  connectionTypes,
  filterConnections,
  groupConnections,
  sortConnections,
  type Connection,
  type ConnectionSort,
  type Direction,
} from '@/graph/connections'

const props = defineProps<{ connections: Connection[] }>()

const emit = defineEmits<{ select: [id: string] }>()

const label = useLabel()
const DIRECTIONS: Direction[] = ['in', 'out', 'both']

const typeId = ref<string | null>(null)
const search = ref('')
const sort = ref<ConnectionSort>('name')
const collapsed = ref<Record<Direction, boolean>>({ in: false, out: false, both: false })
const listEl = ref<HTMLElement | null>(null)

const titles = computed<Record<Direction, string>>(() => ({
  in: label('被指向', 'Incoming'),
  out: label('指向', 'Outgoing'),
  both: label('雙向', 'Two-way'),
}))

const sortOptions = computed(() => [
  { value: 'name', label: label('名稱', 'Name') },
  { value: 'kind', label: label('關係種類', 'Relation') },
  { value: 'type', label: label('類型', 'Type') },
])

const types = computed(() => connectionTypes(props.connections))

const groups = computed(() =>
  groupConnections(sortConnections(filterConnections(props.connections, typeId.value, search.value), sort.value)),
)

const filteredCount = computed(() => DIRECTIONS.reduce((sum, direction) => sum + groups.value[direction].length, 0))

const statusText = computed(() => {
  if (props.connections.length === 0) return label('尚無關係。', 'No relations yet.')
  if (filteredCount.value === 0) return label('沒有符合篩選的節點。', 'No matching nodes.')
  return null
})

function toggle(direction: Direction) {
  collapsed.value[direction] = !collapsed.value[direction]
}

/** Arrow keys move focus between the visible rows. Home and End jump to the ends. */
function onListKey(event: KeyboardEvent) {
  const rows = Array.from(listEl.value?.querySelectorAll<HTMLButtonElement>('.graph-connections__row') ?? [])
  const index = rows.indexOf(event.target as HTMLButtonElement)
  const last = rows.length - 1
  const targets: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: last }
  const target = targets[event.key]
  if (index < 0 || target === undefined) return
  event.preventDefault()
  rows[Math.min(last, Math.max(0, target))].focus()
}
</script>

<template>
  <section class="graph-connections" :aria-label="label('連結', 'Connections')">
    <div class="graph-connections__tools">
      <input
        v-model="search"
        type="search"
        class="nl-input"
        :aria-label="label('搜尋名稱', 'Search by name')"
        :placeholder="label('搜尋名稱', 'Search by name')"
      />
      <select v-model="typeId" class="nl-input" :aria-label="label('類型篩選', 'Filter by type')">
        <option :value="null">{{ label('全部類型', 'All types') }}</option>
        <option v-for="type in types" :key="type.id" :value="type.id">{{ type.name }}</option>
      </select>
      <ViewBar :sort="sort" :sort-options="sortOptions" compact @update:sort="sort = $event as ConnectionSort" />
    </div>

    <p v-if="statusText" class="graph-connections__status">{{ statusText }}</p>

    <div ref="listEl" @keydown="onListKey">
      <section v-for="direction in DIRECTIONS" :key="direction" class="graph-connections__group">
        <h3 class="graph-connections__heading">
          <button
            type="button"
            class="graph-connections__toggle"
            :aria-expanded="!collapsed[direction]"
            @click="toggle(direction)"
          >
            <ChevronDown :size="14" aria-hidden="true" :class="['graph-connections__chevron', { 'is-collapsed': collapsed[direction] }]" />
            <span>{{ titles[direction] }}</span>
            <span class="graph-connections__count">{{ groups[direction].length }}</span>
          </button>
        </h3>
        <ul v-if="!collapsed[direction] && groups[direction].length > 0" class="graph-connections__rows">
          <li v-for="item in groups[direction]" :key="item.edgeId">
            <button type="button" class="graph-connections__row" @click="emit('select', item.other.id)">
              <EntityShape :shape="item.other.shape" :color="item.other.color" />
              <span class="graph-connections__name" :title="item.other.name">{{ item.other.name }}</span>
              <span class="graph-connections__kind" :title="item.kind">{{ item.kind }}</span>
            </button>
          </li>
        </ul>
      </section>
    </div>
  </section>
</template>

<style scoped>
.graph-connections {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  color: var(--ink);
}

.graph-connections__tools {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.graph-connections__tools .nl-input {
  width: 100%;
  min-width: 0;
}

.graph-connections__status {
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
}

.graph-connections__group + .graph-connections__group {
  margin-top: 12px;
}

.graph-connections__heading {
  margin: 0 0 6px;
  font-size: 13px;
}

.graph-connections__toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 0;
  background: transparent;
  border: 0;
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.graph-connections__chevron {
  flex: none;
  transform: rotate(0deg);
}

.graph-connections__chevron.is-collapsed {
  transform: rotate(-90deg);
}

.graph-connections__count {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-muted);
}

.graph-connections__rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.graph-connections__row {
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  background: var(--surface-1);
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.graph-connections__name {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-connections__kind {
  flex: none;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--ink);
}

.graph-connections :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
