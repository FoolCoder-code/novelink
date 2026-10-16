<script setup lang="ts">
import { computed } from 'vue'
import { Columns2, LayoutGrid, List, Table } from 'lucide-vue-next'

export interface ViewBarOption {
  value: string
  label: string
  icon?: 'list' | 'columns' | 'table' | 'grid'
}

const props = withDefaults(
  defineProps<{
    groupOptions?: ViewBarOption[]
    sortOptions?: ViewBarOption[]
    viewOptions?: ViewBarOption[]
    group?: string
    sort?: string
    view?: string
    groupLabel?: string
    sortLabel?: string
    compact?: boolean
  }>(),
  { groupLabel: '分組', sortLabel: '排序', compact: false },
)

const emit = defineEmits<{
  'update:group': [value: string]
  'update:sort': [value: string]
  'update:view': [value: string]
}>()

const icons = { list: List, columns: Columns2, table: Table, grid: LayoutGrid }
const viewEls: (HTMLButtonElement | undefined)[] = []

const viewTabStop = computed(() => {
  const i = (props.viewOptions ?? []).findIndex((o) => o.value === props.view)
  return i < 0 ? 0 : i
})

function selectView(index: number) {
  const option = props.viewOptions?.[index]
  if (!option) return
  emit('update:view', option.value)
  viewEls[index]?.focus()
}

function onViewKey(event: KeyboardEvent, index: number) {
  const count = props.viewOptions?.length ?? 0
  const keys: Record<string, number | undefined> = {
    ArrowRight: (index + 1) % count,
    ArrowLeft: (index - 1 + count) % count,
    Home: 0,
    End: count - 1,
  }
  const next = keys[event.key]
  if (next === undefined) return
  event.preventDefault()
  selectView(next)
}
</script>

<template>
  <div
    class="nl-vb"
    :class="{ 'nl-vb--compact': compact }"
    role="toolbar"
    aria-label="檢視 View options"
  >
    <div v-if="viewOptions?.length" class="nl-seg" role="radiogroup" aria-label="檢視方式 View mode">
      <button
        v-for="(opt, i) in viewOptions"
        :key="opt.value"
        :ref="(el) => (viewEls[i] = el as HTMLButtonElement | undefined)"
        type="button"
        class="nl-seg__item"
        role="radio"
        :aria-checked="opt.value === view"
        :aria-label="opt.label"
        :tabindex="i === viewTabStop ? 0 : -1"
        @click="emit('update:view', opt.value)"
        @keydown="onViewKey($event, i)"
      >
        <component :is="icons[opt.icon ?? 'list']" :size="14" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.nl-vb--compact { gap: 4px; }
.nl-vb--compact .nl-vb__menu { height: var(--control-xs); padding: 0 6px; font-size: 11px; }
.nl-vb--compact .nl-seg__item { width: 22px; height: 20px; }
.nl-seg__item:focus-visible,
.nl-vb__menu:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .nl-seg__item, .nl-vb__menu { transition: none; }
}
</style>
