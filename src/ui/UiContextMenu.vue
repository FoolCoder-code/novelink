<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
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
  return Array.from(rootEl.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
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
      data-ui="context-menu"
      data-layered
      :aria-label="props.label"
      :style="{ left: `${left}px`, top: `${top}px` }"
      @keydown="onKeydown"
    >
      <template v-for="row in props.rows" :key="row.id">
        <div v-if="'separator' in row" role="separator" class="ecm__sep" />
        <button
          v-else
          type="button"
          role="menuitem"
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
  min-width: 160px;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
  font-family: var(--cat-font-sans);
}
.ecm__item {
  position: relative;
  display: flex;
  align-items: center;
  height: var(--cat-control-h);
  padding: 0 var(--cat-space-3);
  border: 0;
  background: transparent;
  color: var(--cat-ink);
  font: 400 var(--cat-text-md) / 1 var(--cat-font-sans);
  white-space: nowrap;
  text-align: left;
  cursor: pointer;
}
.ecm__item:hover,
.ecm__item:focus-visible { background: var(--cat-line-soft); }
.ecm__item:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: -2px; }
.ecm__item--danger { color: var(--cat-danger); }
.ecm__item[aria-disabled='true'] { color: var(--cat-sub); cursor: not-allowed; }
/* The reason a disabled item cannot run, beside it, over the page on purpose. */
.ecm__tip {
  position: absolute;
  top: 50%;
  left: 100%;
  z-index: 41;
  width: max-content;
  max-width: 240px;
  margin-left: var(--cat-space-2);
  padding: var(--cat-space-1) var(--cat-space-2);
  transform: translateY(-50%);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
  font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans);
  white-space: normal;
  pointer-events: none;
}
.ecm__sep { height: 1px; background: var(--cat-line); }
</style>
