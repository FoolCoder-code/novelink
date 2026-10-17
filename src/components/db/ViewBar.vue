<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { Check, ChevronDown, Columns2, LayoutGrid, List, Table } from 'lucide-vue-next'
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
const openKey = ref<MenuKey | null>(null)
const anchorEls: Partial<Record<MenuKey, HTMLElement | undefined>> = {}
const buttonEls: Partial<Record<MenuKey, HTMLButtonElement | undefined>> = {}
const viewEls: (HTMLButtonElement | undefined)[] = []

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

function toggle(key: MenuKey) {
  if (openKey.value === key) close(true)
  else openKey.value = key
}

function close(returnFocus: boolean) {
  const key = openKey.value
  openKey.value = null
  if (returnFocus && key) buttonEls[key]?.focus()
}

function select(m: Menu, value: string) {
  if (m.key === 'group') emit('update:group', value)
  else emit('update:sort', value)
  close(true)
}

function menuItems(): HTMLButtonElement[] {
  const key = openKey.value
  if (!key) return []
  return Array.from(anchorEls[key]?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])
}

watch(openKey, async (key) => {
  if (!key) return
  await nextTick()
  const items = menuItems()
  const checked = items.findIndex((el) => el.getAttribute('aria-checked') === 'true')
  items[Math.max(checked, 0)]?.focus()
})

function onButtonKey(event: KeyboardEvent, key: MenuKey) {
  if (event.key !== 'ArrowDown') return
  event.preventDefault()
  openKey.value = key
}

function onItemKey(event: KeyboardEvent) {
  if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault()
    close(true)
    return
  }
  const items = menuItems()
  const index = items.indexOf(event.currentTarget as HTMLButtonElement)
  const count = items.length
  const keys: Record<string, number | undefined> = {
    ArrowDown: (index + 1) % count,
    ArrowUp: (index - 1 + count) % count,
    Home: 0,
    End: count - 1,
  }
  const next = keys[event.key]
  if (next === undefined) return
  event.preventDefault()
  items[next]?.focus()
}

function onDocPointerDown(event: Event) {
  const key = openKey.value
  if (!key) return
  const anchor = anchorEls[key]
  if (anchor && !anchor.contains(event.target as Node)) close(false)
}

onMounted(() => document.addEventListener('pointerdown', onDocPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocPointerDown))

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
    <div
      v-for="m in menus"
      :key="m.key"
      :ref="(el) => (anchorEls[m.key] = el as HTMLElement | undefined)"
      class="vb-anchor"
    >
      <button
        :ref="(el) => (buttonEls[m.key] = el as HTMLButtonElement | undefined)"
        type="button"
        class="nl-vb__menu"
        aria-haspopup="menu"
        :aria-expanded="openKey === m.key"
        :aria-controls="openKey === m.key ? `${uid}-${m.key}` : undefined"
        @click="toggle(m.key)"
        @keydown="onButtonKey($event, m.key)"
      >
        <span class="vb-trigger__text">{{ m.prefix }}：{{ currentLabel(m) }}</span>
        <ChevronDown :size="12" aria-hidden="true" />
      </button>
      <div
        v-if="openKey === m.key"
        :id="`${uid}-${m.key}`"
        class="vb-menu"
        role="menu"
        :aria-label="m.prefix"
      >
        <button
          v-for="opt in m.options"
          :key="opt.value"
          type="button"
          class="vb-menu__item"
          role="menuitemradio"
          :aria-checked="opt.value === m.value"
          @click="select(m, opt.value)"
          @keydown="onItemKey($event)"
        >
          {{ opt.label }}
          <Check v-if="opt.value === m.value" :size="12" aria-hidden="true" />
        </button>
      </div>
    </div>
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
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 20;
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
