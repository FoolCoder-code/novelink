<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { Check, ChevronDown, Columns2, LayoutGrid, List, Table } from 'lucide-vue-next'
import { useContextMenu, useMenuPanel } from '@/composables/useContextMenu'
import { useLabel } from '@/i18n/label'

export interface ViewBarOption {
  value: string
  label: string
  icon?: 'list' | 'columns' | 'table' | 'grid'
}

type MenuKey = 'group' | 'sort'

interface Menu {
  key: MenuKey
  prefix: string
  options: ViewBarOption[]
  value?: string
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
  { compact: false },
)

const label = useLabel()

const emit = defineEmits<{
  'update:group': [value: string]
  'update:sort': [value: string]
  'update:view': [value: string]
}>()

const icons = { list: List, columns: Columns2, table: Table, grid: LayoutGrid }
const uid = useId()
// One menu open at a time; the subject is its key.
const menu = useContextMenu<MenuKey>()
const panel = ref<HTMLElement>()
const viewEls: (HTMLButtonElement | undefined)[] = []
const openKey = computed(() => menu.state.value?.subject ?? null)
const openMenu = computed(() => menus.value.find((m) => m.key === openKey.value))
const { left, top, onKeydown } = useMenuPanel(panel, {
  anchor: () => menu.state.value?.anchor,
  trigger: () => menu.state.value?.trigger,
  onDismiss: menu.dismiss,
  gap: 4,
  initial: (items) => items.find((el) => el.getAttribute('aria-checked') === 'true'),
})

const menus = computed<Menu[]>(() =>
  [
    { key: 'group' as const, prefix: props.groupLabel ?? label('分組', 'Group'), options: props.groupOptions ?? [], value: props.group },
    { key: 'sort' as const, prefix: props.sortLabel ?? label('排序', 'Sort'), options: props.sortOptions ?? [], value: props.sort },
  ].filter((m) => m.options.length > 0),
)

const viewTabStop = computed(() => {
  const i = (props.viewOptions ?? []).findIndex((o) => o.value === props.view)
  return i < 0 ? 0 : i
})

function currentLabel(m: Menu) {
  return m.options.find((o) => o.value === m.value)?.label ?? m.options[0].label
}

function select(m: Menu, value: string) {
  if (m.key === 'group') emit('update:group', value)
  else emit('update:sort', value)
  menu.dismiss(true)
}

function onButtonKey(event: KeyboardEvent, key: MenuKey) {
  if (event.key !== 'ArrowDown' || openKey.value === key) return
  event.preventDefault()
  menu.toggle(key, event.currentTarget as HTMLElement)
}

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
    :aria-label="label('檢視', 'View options')"
  >
    <div v-for="m in menus" :key="m.key" class="vb-anchor">
      <button
        type="button"
        class="nl-vb__menu"
        aria-haspopup="menu"
        :aria-expanded="openKey === m.key"
        :aria-controls="openKey === m.key ? `${uid}-${m.key}` : undefined"
        @click="menu.toggle(m.key, $event.currentTarget as HTMLElement)"
        @keydown="onButtonKey($event, m.key)"
      >
        <span class="vb-trigger__text">{{ m.prefix }}：{{ currentLabel(m) }}</span>
        <ChevronDown :size="12" aria-hidden="true" />
      </button>
    </div>
    <Teleport to="body">
      <div
        v-if="openMenu"
        :id="`${uid}-${openMenu.key}`"
        ref="panel"
        class="vb-menu"
        role="menu"
        :aria-label="openMenu.prefix"
        :style="{ left: `${left}px`, top: `${top}px` }"
        @keydown="onKeydown"
      >
        <button
          v-for="opt in openMenu.options"
          :key="opt.value"
          type="button"
          class="vb-menu__item"
          role="menuitemradio"
          tabindex="-1"
          :aria-checked="opt.value === openMenu.value"
          @click="select(openMenu, opt.value)"
        >
          {{ opt.label }}
          <Check v-if="opt.value === openMenu.value" :size="12" aria-hidden="true" />
        </button>
      </div>
    </Teleport>
    <div v-if="viewOptions?.length" class="nl-seg" role="radiogroup" :aria-label="label('檢視方式', 'View mode')">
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
.nl-vb__menu { max-width: 100%; min-width: 0; }
.nl-vb--compact { gap: 4px; }
.nl-vb--compact .nl-vb__menu { height: var(--control-xs); padding: 0 6px; font-size: 11px; }
.nl-vb--compact .nl-seg__item { width: 22px; height: 20px; }
.nl-vb { flex-wrap: wrap; min-width: 0; }
.vb-anchor { position: relative; min-width: 0; max-width: 100%; }
.vb-trigger__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vb-menu {
  position: fixed;
  z-index: var(--layer-menu);
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 120px;
  padding: 4px;
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
}
.vb-menu__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: var(--control-sm);
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}
.vb-menu__item:hover { background: var(--surface-0); }
.nl-seg__item:focus-visible,
.nl-vb__menu:focus-visible,
.vb-menu__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .nl-seg__item, .nl-vb__menu { transition: none; }
}
</style>
