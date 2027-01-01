<script setup lang="ts">
import { ref, useId } from 'vue'
import { Check } from 'lucide-vue-next'
import type { MenuItem, MenuRow } from '@/composables/menuModel'
import type { Box } from '@/composables/placePopup'
import { useMenuPanel, type DismissFocus } from '@/composables/useContextMenu'

const props = defineProps<{
  /** The cursor as a zero-size box, or the element the menu belongs to. */
  anchor: Box
  rows: MenuRow[]
  /** The button that opened the menu: it toggles the menu itself, so a press on it is not outside. */
  trigger?: HTMLElement
  /** Accessible name of the menu. */
  label: string
}>()

const emit = defineEmits<{
  select: [item: MenuItem]
  /** `returnFocus` is false after an outside click, 'tab' after a Tab. */
  dismiss: [returnFocus: DismissFocus]
}>()

// The reason's widest box (240px) and its gap.
const TIP_ROOM = 252
const rootEl = ref<HTMLElement>()
const uid = useId()
// The disabled item whose reason is showing, under the pointer or keyboard focus.
const tipFor = ref<MenuItem['id'] | null>(null)
// The reason goes on the left when the right side of the window has no room for it.
const tipStart = ref(false)
const { left, top, onKeydown } = useMenuPanel(rootEl, {
  anchor: () => props.anchor,
  trigger: () => props.trigger,
  onDismiss: (returnFocus) => emit('dismiss', returnFocus),
})

function tipId(item: MenuItem): string {
  return `${uid}-tip-${item.id}`
}

// A disabled item is focusable, so its reason can be read, but it never runs.
function activate(item: MenuItem) {
  if (item.disabledReason) return
  emit('select', item)
}

function showTip(item: MenuItem, event: Event) {
  tipFor.value = item.disabledReason ? item.id : null
  tipStart.value = (event.currentTarget as HTMLElement).getBoundingClientRect().right + TIP_ROOM > window.innerWidth
}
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
          @pointerenter="showTip(row, $event)"
          @pointerleave="tipFor = null"
          @focus="showTip(row, $event)"
          @blur="tipFor = null"
        >
          <Check v-if="row.checked !== undefined" :size="14" class="ecm__check" :class="{ 'is-on': row.checked }" aria-hidden="true" />
          <span class="ecm__label">{{ row.label }}</span>
          <span v-if="row.disabledReason" :id="tipId(row)" v-show="tipFor === row.id" class="ecm__tip" :class="{ 'ecm__tip--start': tipStart }" aria-hidden="true">{{ row.disabledReason }}</span>
        </button>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.ecm {
  position: fixed;
  z-index: var(--layer-menu);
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
  z-index: 1;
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
.ecm__tip--start {
  right: 100%;
  left: auto;
  margin-right: 6px;
  margin-left: 0;
}
.ecm__sep {
  height: 1px;
  margin: 2px 4px;
  background: var(--border);
}
</style>
