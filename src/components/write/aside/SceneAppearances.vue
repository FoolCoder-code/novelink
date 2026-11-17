<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import type { Appearance } from '@/api/manuscript'
import type { EffectiveType } from '@/api/world'
import { colorVar } from '@/db/entityVisual'
import UiShapeMark from '@/ui/UiShapeMark.vue'
import ViewBar, { type ViewBarOption } from '@/ui/UiViewBar.vue'
import { useLabel } from '@/i18n/label'
import { groupAppearances, type CountSort } from './asideModel'

// rows is null while the scene is loading.
const props = defineProps<{ rows: Appearance[] | null; types: EffectiveType[]; selectedId: string | null }>()
const emit = defineEmits<{ select: [entryId: string] }>()

const label = useLabel()
const titleId = useId()
const typeFilter = ref('')
const sort = ref<CountSort>('count-desc')
const view = ref<'list' | 'table' | 'columns'>('list')

const groups = computed(() =>
  groupAppearances(props.rows ?? [], props.types, {
    typeId: typeFilter.value || null,
    sort: sort.value,
    uncategorized: label('未分類', 'Uncategorized'),
  }),
)
const flatRows = computed(() => groups.value.flatMap((group) => group.rows.map((row) => ({ row, group }))))
const typeOptions = computed<ViewBarOption[]>(() => [
  { value: '', label: label('全部類型', 'All types') },
  ...props.types.map(({ entryType }) => ({ value: entryType.id, label: entryType.name })),
])
const sortOptions = computed<ViewBarOption[]>(() => [
  { value: 'count-desc', label: label('次數多到少', 'Most first') },
  { value: 'count-asc', label: label('次數少到多', 'Fewest first') },
])
const viewOptions: ViewBarOption[] = [
  { value: 'list', label: label('清單', 'List'), icon: 'list' },
  { value: 'table', label: label('表格', 'Table'), icon: 'table' },
  { value: 'columns', label: label('欄位', 'Columns'), icon: 'columns' },
]

const MOVES: Record<string, (index: number, last: number) => number> = {
  ArrowDown: (index, last) => Math.min(index + 1, last),
  ArrowUp: (index) => Math.max(index - 1, 0),
  Home: () => 0,
  End: (_index, last) => last,
}

// Arrow keys and Home/End move focus between the row buttons inside the list.
function onKeydown(event: KeyboardEvent) {
  const move = MOVES[event.key]
  const target = event.target as HTMLElement
  if (!move || !target.classList.contains('nl-aside__row')) return
  const buttons = Array.from(
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('.nl-aside__row'),
  )
  const index = buttons.indexOf(target as HTMLButtonElement)
  if (index < 0) return
  event.preventDefault()
  buttons[move(index, buttons.length - 1)]?.focus()
}
</script>

<template>
  <section class="nl-aside__appearances" :aria-labelledby="titleId">
    <h3 :id="titleId" class="nl-aside__title">
      {{ label('本場景出現', 'In this scene') }}
      <span class="nl-aside__mono nl-aside__count">{{ props.rows?.length ?? 0 }}</span>
    </h3>

    <p v-if="props.rows && props.rows.length === 0" class="nl-aside__empty">
      {{ label('這個場景還沒有引用條目', 'No entries are referenced in this scene yet') }}
    </p>

    <template v-else-if="props.rows && props.rows.length > 0">
      <ViewBar
        :group-options="typeOptions"
        :group="typeFilter"
        :group-label="label('類型', 'Type')"
        :sort-options="sortOptions"
        :sort="sort"
        :sort-label="label('次數', 'Count')"
        :view-options="viewOptions"
        :view="view"
        @update:group="typeFilter = $event"
        @update:sort="sort = $event as CountSort"
        @update:view="view = $event as typeof view"
      />

      <div v-if="view !== 'table'" class="nl-aside__groups" :class="`is-${view}`" @keydown="onKeydown">
        <section v-for="group in groups" :key="group.key" class="nl-aside__group">
          <h4 class="nl-aside__group-title">{{ group.typeName }} · {{ group.rows.length }}</h4>
          <ul class="nl-aside__rows">
            <li v-for="row in group.rows" :key="row.entryId">
              <button
                type="button"
                class="nl-aside__row"
                :aria-current="row.entryId === props.selectedId ? 'true' : undefined"
                @click="emit('select', row.entryId)"
                @keydown.enter.prevent="emit('select', row.entryId)"
              >
                <UiShapeMark :shape="group.shape" :color="colorVar(group.color)" :size="10" />
                <span class="nl-aside__row-name">{{ row.name ?? '' }}</span>
                <span class="nl-aside__mono">×{{ row.count }}</span>
              </button>
            </li>
          </ul>
        </section>
      </div>

      <div v-else class="nl-aside__table-wrap" @keydown="onKeydown">
        <table class="nl-aside__table">
          <thead>
            <tr>
              <th scope="col">{{ label('名稱', 'Name') }}</th>
              <th scope="col">{{ label('類型', 'Type') }}</th>
              <th scope="col">{{ label('次數', 'Count') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="{ row, group } in flatRows" :key="row.entryId">
              <td>
                <button
                  type="button"
                  class="nl-aside__row"
                  :aria-current="row.entryId === props.selectedId ? 'true' : undefined"
                  @click="emit('select', row.entryId)"
                  @keydown.enter.prevent="emit('select', row.entryId)"
                >
                  <UiShapeMark :shape="group.shape" :color="colorVar(group.color)" :size="10" />
                  <span class="nl-aside__row-name">{{ row.name ?? '' }}</span>
                </button>
              </td>
              <td>{{ group.typeName }}</td>
              <td class="nl-aside__mono">×{{ row.count }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>

<style scoped>
.nl-aside__appearances { display: flex; flex-direction: column; gap: var(--cat-space-3); padding: var(--cat-space-4); font-family: var(--cat-font-sans); color: var(--cat-ink); }
.nl-aside__title { display: flex; align-items: center; gap: var(--cat-space-2); margin: 0; font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); }
.nl-aside__count { color: var(--cat-sub); }
.nl-aside__mono { font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-mono); color: var(--cat-sub); }
.nl-aside__empty { margin: 0; font: 400 var(--cat-text-md) / 1.4 var(--cat-font-sans); color: var(--cat-sub); }
.nl-aside__groups.is-columns { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: var(--cat-space-3); }
.nl-aside__group-title { margin: var(--cat-space-2) 0 var(--cat-space-1); font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-sans); color: var(--cat-sub); }
.nl-aside__rows { margin: 0; padding: 0; list-style: none; }
.nl-aside__row { display: flex; align-items: center; gap: var(--cat-space-2); width: 100%; min-height: var(--cat-control-h); padding: var(--cat-space-1) var(--cat-space-2); border: 0; border-radius: var(--cat-radius); background: transparent; color: var(--cat-ink); font: 400 var(--cat-text-md) / 1.3 var(--cat-font-sans); text-align: left; cursor: pointer; }
.nl-aside__row:hover { background: var(--cat-line-soft); }
.nl-aside__row[aria-current='true'] { background: var(--cat-sel); color: var(--cat-sel-ink); font-weight: 700; }
.nl-aside__row-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nl-aside__table { width: 100%; border-collapse: collapse; font: 400 var(--cat-text-md) / 1.3 var(--cat-font-sans); }
.nl-aside__table th { padding: var(--cat-space-1) var(--cat-space-2); font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-sans); text-align: left; color: var(--cat-sub); }
.nl-aside__table td { padding: 0 var(--cat-space-1); vertical-align: middle; }
.nl-aside__appearances :focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
</style>
