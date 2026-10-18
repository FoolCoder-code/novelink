<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

export interface ContextMenuItem {
  id: string
  label: string
  danger?: boolean
}

/** A divider. Not a menuitem, so arrow keys skip it. */
export interface ContextMenuSeparator {
  id: string
  separator: true
}

const props = defineProps<{
  x: number
  y: number
  items: (ContextMenuItem | ContextMenuSeparator)[]
  /** Accessible name of the menu. */
  label: string
}>()

const emit = defineEmits<{
  select: [id: string]
  /** `returnFocus` is false when the user moved focus away (outside click or Tab). */
  dismiss: [returnFocus: boolean]
}>()

const EDGE = 4
const rootEl = ref<HTMLElement>()
const left = ref(props.x)
const top = ref(props.y)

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
      <template v-for="item in props.items" :key="item.id">
        <div v-if="'separator' in item" role="separator" class="ecm__sep" />
        <button
          v-else
          type="button"
          role="menuitem"
          tabindex="-1"
          class="ecm__item"
          :class="{ 'ecm__item--danger': item.danger }"
          :data-id="item.id"
          @click="emit('select', item.id)"
          @keydown.enter.prevent="emit('select', item.id)"
          @keydown.space.prevent="emit('select', item.id)"
        >
          {{ item.label }}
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
.ecm__item {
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
.ecm__sep {
  height: 1px;
  margin: 2px 4px;
  background: var(--border);
}
</style>
