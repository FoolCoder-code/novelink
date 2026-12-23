<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { Check } from 'lucide-vue-next'
import type { MenuItem, MenuRow } from '@/composables/menuModel'

const props = defineProps<{
  x: number
  y: number
  rows: MenuRow[]
  /** Accessible name of the menu. */
  label: string
}>()

const emit = defineEmits<{
  select: [item: MenuItem]
  /** `returnFocus` is false when the user moved focus away (outside click or Tab). */
  dismiss: [returnFocus: boolean]
}>()

const EDGE = 4
const rootEl = ref<HTMLElement>()
const left = ref(props.x)
const top = ref(props.y)
const uid = useId()
// The disabled item whose reason is showing, under the pointer or keyboard focus.
const tipFor = ref<MenuItem['id'] | null>(null)

function tipId(item: MenuItem): string {
  return `${uid}-tip-${item.id}`
}

function itemEls(): HTMLButtonElement[] {
  return Array.from(rootEl.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"], [role="menuitemradio"]') ?? [])
}

// Keeps the menu inside the viewport once its size is known.
function place() {
  const el = rootEl.value
  if (!el) return
  left.value = Math.max(EDGE, Math.min(props.x, window.innerWidth - el.offsetWidth - EDGE))
  top.value = Math.max(EDGE, Math.min(props.y, window.innerHeight - el.offsetHeight - EDGE))
}

// A disabled item is focusable, so its reason can be read, but it never runs.
function activate(item: MenuItem) {
  if (item.disabledReason) return
  emit('select', item)
}

function showTip(item: MenuItem) {
  tipFor.value = item.disabledReason ? item.id : null
}

function step(event: KeyboardEvent, items: HTMLButtonElement[]) {
  const index = items.indexOf(document.activeElement as HTMLButtonElement)
  const count = items.length
  const targets: Record<string, number> = {
    ArrowDown: (index + 1) % count,
    ArrowUp: (index - 1 + count) % count,
    Home: 0,
    End: count - 1,
  }
  const next = targets[event.key]
  if (next === undefined) return
  event.preventDefault()
  items[next]?.focus()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('dismiss', true)
  } else if (event.key === 'Tab') {
    emit('dismiss', false)
  } else {
    step(event, itemEls())
  }
}

function onDocPointerDown(event: Event) {
  if (!rootEl.value?.contains(event.target as Node)) emit('dismiss', false)
}

onMounted(async () => {
  document.addEventListener('pointerdown', onDocPointerDown)
  await nextTick()
  place()
  itemEls()[0]?.focus()
})

onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocPointerDown))
</script>

<template>
  <Teleport to="body">
    <div
      ref="rootEl"
      class="ecm"
      role="menu"
      :aria-label="props.label"
      :style="{ left: `${left}px`, top: `${top}px` }"
      @keydown="onKeydown"
    >
      <template v-for="row in props.rows" :key="row.id">
        <div v-if="'separator' in row" role="separator" class="ecm__sep" />
        <button
          v-else
          type="button"
          :role="row.checked === undefined ? 'menuitem' : 'menuitemradio'"
          :aria-checked="row.checked === undefined ? undefined : row.checked"
          tabindex="-1"
          class="ecm__item"
          :class="{ 'ecm__item--danger': row.danger }"
          :aria-disabled="row.disabledReason ? 'true' : undefined"
          :aria-describedby="row.disabledReason ? tipId(row) : undefined"
          :data-id="row.id"
          @click="activate(row)"
          @keydown.enter.prevent="activate(row)"
          @keydown.space.prevent="activate(row)"
          @pointerenter="showTip(row)"
          @pointerleave="tipFor = null"
          @focus="showTip(row)"
          @blur="tipFor = null"
        >
          <Check v-if="row.checked !== undefined" :size="14" class="ecm__check" :class="{ 'is-on': row.checked }" aria-hidden="true" />
          <span class="ecm__label">{{ row.label }}</span>
          <span v-if="row.disabledReason" :id="tipId(row)" v-show="tipFor === row.id" class="ecm__tip" aria-hidden="true">{{ row.disabledReason }}</span>
        </button>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.ecm {
  position: fixed;
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 160px;
  padding: 4px;
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
}
.ecm__check { flex: none; margin-right: 6px; visibility: hidden; }
.ecm__check.is-on { visibility: visible; }
.ecm__item {
  position: relative;
  display: flex;
  align-items: center;
  height: var(--control-sm);
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
  white-space: nowrap;
  text-align: left;
  cursor: pointer;
}
.ecm__item:hover,
.ecm__item:focus-visible { background: var(--surface-0); }
.ecm__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.ecm__item--danger { color: var(--danger); }
.ecm__item[aria-disabled='true'] {
  color: var(--ink-disabled);
  cursor: not-allowed;
}
.ecm__tip {
  position: absolute;
  top: 50%;
  left: 100%;
  z-index: 41;
  width: max-content;
  max-width: 240px;
  margin-left: 6px;
  padding: 4px 8px;
  transform: translateY(-50%);
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  box-shadow: var(--shadow-md);
  color: var(--ink);
  font-size: 12px;
  line-height: 16px;
  white-space: normal;
  pointer-events: none;
}
.ecm__sep {
  height: 1px;
  margin: 2px 4px;
  background: var(--border);
}
</style>
