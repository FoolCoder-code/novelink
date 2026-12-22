<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import MarqueeText from '@/components/MarqueeText.vue'
import EntityShape from '@/components/db/EntityShape.vue'
import ViewBar from '@/components/db/ViewBar.vue'
import { arrangeDirectory, type DirectoryGroup, type DirectoryRow, type DirectorySort } from '@/graph/directory'
import { useLabel } from '@/i18n/label'

/** `types` holds the type ids in the order of the database. */
const props = defineProps<{ rows: DirectoryRow[]; types: string[]; selectedId: string | null }>()
const emit = defineEmits<{ select: [id: string] }>()

/** Every line has this height, so the list draws only the ones in view and stays quick with thousands of entries. */
const LINE_PX = 28
const SPARE_LINES = 8
/** Until the list has been measured. */
const FALLBACK_PX = 600

const label = useLabel()
/** Whether the list follows the filters is kept per machine. */
const FOLLOW_KEY = 'novelink.graph.followFilters'
const query = reactive({ text: '', group: 'type' as DirectoryGroup, sort: 'relations' as DirectorySort, onlyShown: localStorage.getItem(FOLLOW_KEY) === 'true' })
watch(() => query.onlyShown, (on) => localStorage.setItem(FOLLOW_KEY, String(on)))
/** The line under the pointer or the focus. A name too long for it slides to its end. */
const lively = ref<number | null>(null)
/** Closed types are kept per machine, so the list looks the same the next time. */
const CLOSED_KEY = 'novelink.graph.closedTypes'
function readClosed(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
  } catch {
    // Unreadable value: everything is open.
    return []
  }
}
const closed = ref(readClosed())
watch(closed, (ids) => localStorage.setItem(CLOSED_KEY, JSON.stringify(ids)))

const items = computed(() => arrangeDirectory(props.rows, props.types, query, closed.value))
const count = computed(() => items.value.reduce((sum, item) => sum + (item.kind === 'heading' ? item.count : query.group === 'none' ? 1 : 0), 0))

const list = ref<HTMLElement | null>(null)
const top = ref(0)
const height = ref(0)
const first = computed(() => Math.max(0, Math.floor(top.value / LINE_PX) - SPARE_LINES))
const shown = computed(() => items.value.slice(first.value, first.value + Math.ceil((height.value || FALLBACK_PX) / LINE_PX) + 2 * SPARE_LINES))

const groupOptions = computed(() => [
  { value: 'type', label: label('類型', 'Type') },
  { value: 'none', label: label('無', 'None') },
])
const sortOptions = computed(() => [
  { value: 'relations', label: label('關係數', 'Relations') },
  { value: 'name', label: label('名稱', 'Name') },
])

const canPick = (index: number) => {
  const item = items.value[index]
  return item !== undefined && (item.kind === 'heading' || !item.row.hidden)
}
/** The one line that Tab stops at. The arrow keys go on from there. */
const tabStop = computed(() => {
  const selected = items.value.findIndex((item, i) => item.kind === 'row' && item.row.id === props.selectedId && canPick(i))
  return selected >= 0 ? selected : items.value.findIndex((_, i) => canPick(i))
})

function toggle(typeId: string) {
  closed.value = closed.value.includes(typeId) ? closed.value.filter((id) => id !== typeId) : [...closed.value, typeId]
}

/** Scrolls just far enough to show the line. */
function reveal(index: number) {
  const el = list.value
  if (!el || index < 0) return
  const [from, to] = [index * LINE_PX, (index + 1) * LINE_PX]
  const room = el.clientHeight || FALLBACK_PX
  if (from < el.scrollTop) el.scrollTop = from
  else if (to > el.scrollTop + room) el.scrollTop = to - room
  top.value = el.scrollTop
}

async function onKeydown(event: KeyboardEvent, index: number) {
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (step === 0) return
  event.preventDefault()
  let next = index + step
  while (next >= 0 && next < items.value.length && !canPick(next)) next += step
  if (!canPick(next)) return
  reveal(next)
  await nextTick()
  list.value?.querySelector<HTMLElement>(`[data-line="${next}"]`)?.focus()
}

watch(query, () => {
  if (list.value) list.value.scrollTop = 0
  top.value = 0
})
// A node picked in the graph shows up here too.
watch(() => props.selectedId, async (id) => {
  if (id === null) return
  const typeId = props.rows.find((row) => row.id === id)?.typeId
  if (typeId !== undefined && closed.value.includes(typeId)) toggle(typeId)
  await nextTick()
  reveal(items.value.findIndex((item) => item.kind === 'row' && item.row.id === id))
}, { immediate: true, flush: 'post' })

let observer: ResizeObserver | null = null
onMounted(() => {
  height.value = list.value?.clientHeight ?? 0
  if (typeof ResizeObserver === 'undefined' || !list.value) return
  observer = new ResizeObserver(() => (height.value = list.value?.clientHeight ?? 0))
  observer.observe(list.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <section class="graph-dir" :aria-label="label('條目清單', 'Entries')">
    <label class="graph-dir__follow">
      <input v-model="query.onlyShown" type="checkbox" data-testid="follow" />
      <span>{{ label('跟隨過濾', 'Follow filters') }}</span>
    </label>
    <input
      v-model="query.text"
      type="search"
      class="nl-input graph-dir__find"
      :placeholder="label('在目錄中尋找', 'Find in the list')"
      :aria-label="label('在目錄中尋找', 'Find in the list')"
    />
    <ViewBar
      compact
      :group-options="groupOptions"
      :group="query.group"
      :sort-options="sortOptions"
      :sort="query.sort"
      @update:group="query.group = $event as DirectoryGroup"
      @update:sort="query.sort = $event as DirectorySort"
    />
    <p class="graph-dir__count">{{ label(`${count} 條目`, `${count} entries`) }}</p>
    <div ref="list" class="graph-dir__scroll nl-scroll" @scroll.passive="top = list?.scrollTop ?? 0">
      <ul class="graph-dir__list" :style="{ height: `${items.length * LINE_PX}px`, paddingTop: `${first * LINE_PX}px` }">
        <template v-for="(item, i) in shown" :key="item.kind === 'row' ? item.row.id : `type:${item.id}`">
          <li v-if="item.kind === 'heading'">
            <button
              type="button"
              class="graph-dir__line graph-dir__heading"
              :data-line="first + i"
              :aria-expanded="item.open"
              :tabindex="first + i === tabStop ? 0 : -1"
              @click="toggle(item.id)"
              @keydown="onKeydown($event, first + i)"
              @mouseenter="lively = first + i"
              @mouseleave="lively = null"
              @focus="lively = first + i"
              @blur="lively = null"
            >
              <component :is="item.open ? ChevronDown : ChevronRight" :size="14" aria-hidden="true" />
              <MarqueeText class="graph-dir__name" :run="lively === first + i">{{ item.name }}</MarqueeText>
              <span class="graph-dir__end">{{ item.count }}</span>
            </button>
          </li>
          <li v-else :aria-setsize="items.length" :aria-posinset="first + i + 1">
            <button
              type="button"
              class="graph-dir__line graph-dir__row nl-locked"
              :class="{ 'graph-dir__row--grouped': query.group === 'type' }"
              :data-line="first + i"
              :aria-pressed="item.row.id === selectedId"
              :aria-disabled="item.row.hidden || undefined"
              :inert="item.row.hidden"
              :tabindex="first + i === tabStop ? 0 : -1"
              @click="emit('select', item.row.id)"
              @keydown="onKeydown($event, first + i)"
              @mouseenter="lively = first + i"
              @mouseleave="lively = null"
              @focus="lively = first + i"
              @blur="lively = null"
            >
              <EntityShape :shape="item.row.shape" :color="item.row.color" :size="10" />
              <MarqueeText class="graph-dir__name" :run="lively === first + i">{{ item.row.name }}</MarqueeText>
              <span class="graph-dir__end">{{ item.row.relations }}</span>
            </button>
          </li>
        </template>
      </ul>
    </div>
    <p v-if="count === 0" class="graph-dir__count">{{ label('沒有符合的條目', 'No matching entries') }}</p>
  </section>
</template>

<style scoped>
.graph-dir { display: flex; flex: 1; flex-direction: column; gap: var(--space-2); min-height: 0; min-width: 0; }
.graph-dir__find { box-sizing: border-box; width: 100%; min-width: 0; }
.graph-dir__follow { display: flex; align-items: center; gap: var(--space-2); font-size: 12px; color: var(--ink); cursor: pointer; }
.graph-dir__follow input { flex: none; margin: 0; }
.graph-dir__count { margin: 0; font-size: 12px; color: var(--ink-muted); }
/* The bar stands in the margin of the sidebar. */
.graph-dir__scroll { flex: 1; min-height: 0; margin: 0 -12px 0 calc(var(--space-2) * -1); }
.graph-dir__list { box-sizing: border-box; margin: 0; padding: 0; list-style: none; }
.graph-dir__line {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  box-sizing: border-box;
  width: 100%;
  height: 28px;
  padding: 0 var(--space-2);
}
.graph-dir__heading { gap: 4px; border: 0; border-radius: var(--radius-md); background: transparent; font: inherit; font-size: 12px; font-weight: 600; text-align: left; color: var(--ink-muted); cursor: pointer; }
.graph-dir__heading:hover { background: var(--surface-1); color: var(--ink); }
.graph-dir__heading:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.graph-dir__row {
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
/* A row that the filters hide keeps the shared look of what cannot be used. */
.graph-dir__row:not([aria-disabled]) { background: transparent; color: var(--ink); }
.graph-dir__row[aria-disabled] svg { opacity: 0.4; }
.graph-dir__row:not([aria-disabled]):hover { background: var(--surface-1); }
.graph-dir__row[aria-pressed='true']:not([aria-disabled]) { border-color: color-mix(in srgb, var(--accent-text) 18%, var(--border)); background: var(--accent-tint); color: var(--accent-text); }
.graph-dir__row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
/* The shape stands under the first letter of the type: past its space, the arrow and the gap, less the border of the row. */
.graph-dir__row--grouped { padding-left: calc(var(--space-2) + 17px); }
.graph-dir__name { flex: 1; min-width: 0; }
.graph-dir__end { flex: none; font-family: var(--font-mono); font-size: 11px; font-variant-numeric: tabular-nums; color: var(--ink-muted); }
</style>
