<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useLabel } from '@/i18n/label'
import UiIcon from './UiIcon.vue'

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
    class="ui-vb"
    :class="{ 'ui-vb--compact': compact }"
    role="toolbar"
    data-ui="view-bar"
    data-ui-flow
    :aria-label="label('檢視', 'View options')"
  >
    <div
      v-for="m in menus"
      :key="m.key"
      :ref="(el) => (anchorEls[m.key] = el as HTMLElement | undefined)"
      class="ui-vb__anchor"
    >
      <button
        :ref="(el) => (buttonEls[m.key] = el as HTMLButtonElement | undefined)"
        type="button"
        class="ui-vb__menu"
        aria-haspopup="menu"
        :aria-expanded="openKey === m.key"
        :aria-controls="openKey === m.key ? `${uid}-${m.key}` : undefined"
        @click="toggle(m.key)"
        @keydown="onButtonKey($event, m.key)"
      >
        <span class="ui-vb__text">{{ m.prefix }}：{{ currentLabel(m) }}</span>
        <UiIcon name="chevron-down" :size="12" />
      </button>
      <div
        v-if="openKey === m.key"
        :id="`${uid}-${m.key}`"
        class="ui-vb__menu-list"
        role="menu"
        :aria-label="m.prefix"
      >
        <button
          v-for="opt in m.options"
          :key="opt.value"
          type="button"
          class="ui-vb__item"
          role="menuitemradio"
          :aria-checked="opt.value === m.value"
          @click="select(m, opt.value)"
          @keydown="onItemKey($event)"
        >
          {{ opt.label }}
          <UiIcon v-if="opt.value === m.value" name="check" :size="12" />
        </button>
      </div>
    </div>
    <div v-if="viewOptions?.length" class="ui-vb__seg" role="radiogroup" :aria-label="label('檢視方式', 'View mode')">
      <button
        v-for="(opt, i) in viewOptions"
        :key="opt.value"
        :ref="(el) => (viewEls[i] = el as HTMLButtonElement | undefined)"
        type="button"
        class="ui-vb__seg-item"
        role="radio"
        :aria-checked="opt.value === view"
        :aria-label="opt.label"
        :tabindex="i === viewTabStop ? 0 : -1"
        @click="emit('update:view', opt.value)"
        @keydown="onViewKey($event, i)"
      >
        <UiIcon :name="opt.icon ?? 'list'" :size="14" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.ui-vb { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cat-space-2); min-width: 0; }
.ui-vb--compact { gap: var(--cat-space-1); }

.ui-vb__anchor { position: relative; min-width: 0; max-width: 100%; }

.ui-vb__menu {
  display: inline-flex;
  align-items: center;
  gap: var(--cat-space-1);
  box-sizing: border-box;
  max-width: 100%;
  min-width: 0;
  height: var(--cat-control-h);
  padding: 0 var(--cat-space-3);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-bg);
  color: var(--cat-ink);
  font: 500 var(--cat-text-sm) / 1 var(--cat-font-sans);
  white-space: nowrap;
  cursor: pointer;
}

.ui-vb--compact .ui-vb__menu { height: 24px; padding: 0 var(--cat-space-2); }
.ui-vb__menu:hover { background: var(--cat-line-soft); }
.ui-vb__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Opened over the page, on purpose. */
.ui-vb__menu-list {
  position: absolute;
  top: calc(100% + var(--cat-space-1));
  left: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  min-width: 120px;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
}

.ui-vb__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--cat-space-2);
  height: var(--cat-control-h);
  padding: 0 var(--cat-space-3);
  border: 0;
  background: transparent;
  color: var(--cat-ink);
  font: 400 var(--cat-text-md) / 1 var(--cat-font-sans);
  white-space: nowrap;
  cursor: pointer;
}

.ui-vb__item + .ui-vb__item { border-top: 1px solid var(--cat-line-soft); }
.ui-vb__item:hover { background: var(--cat-line-soft); }
.ui-vb__item[aria-checked='true'] { font-weight: 700; }

.ui-vb__seg { display: inline-flex; margin-left: auto; border: 1px solid var(--cat-ink); border-radius: var(--cat-radius); }

.ui-vb__seg-item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--cat-control-h);
  height: calc(var(--cat-control-h) - 2px);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--cat-ink);
  cursor: pointer;
}

.ui-vb--compact .ui-vb__seg-item { width: 24px; height: 22px; }
.ui-vb__seg-item + .ui-vb__seg-item { border-left: 1px solid var(--cat-line-soft); }
.ui-vb__seg-item:hover { background: var(--cat-line-soft); }
.ui-vb__seg-item[aria-checked='true'] { background: var(--cat-sel); color: var(--cat-sel-ink); }

.ui-vb__menu:focus-visible,
.ui-vb__item:focus-visible,
.ui-vb__seg-item:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.ui-vb__item:focus-visible { outline-offset: -2px; }
</style>
