<script setup lang="ts">
import { ref, useId } from 'vue'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import { useContextMenu, useMenuPanel } from '@/composables/useContextMenu'

/**
 * The ⋯ menu of a folder box. Items sit in a tree: each section is a branch that can fold,
 * and its items hang under it. Colour is only for a danger item.
 */
export type FolderMenuItem = {
  key: string
  label: string
  danger?: boolean
  /** Set when the item cannot run here. It stays reachable, dimmed, and says why. */
  disabledReason?: string
}
export type FolderMenuSection = { id: string; label: string; items: FolderMenuItem[] }

defineProps<{ label: string; sections: FolderMenuSection[] }>()
const emit = defineEmits<{ select: [key: string] }>()

// The reason's widest box (240px) and its gap.
const TIP_ROOM = 252
const uid = useId()
const menu = useContextMenu()
const panel = ref<HTMLElement>()
const folded = ref<Set<string>>(new Set())
// The disabled item whose reason is showing, and whether it goes on the left for lack of room on the right.
const tipFor = ref<string | null>(null)
const tipStart = ref(false)
const { left, top, onKeydown } = useMenuPanel(panel, {
  anchor: () => menu.state.value?.anchor,
  trigger: () => menu.state.value?.trigger,
  onDismiss: menu.dismiss,
  gap: 4,
  align: 'end',
})

function toggle(id: string) {
  const next = new Set(folded.value)
  if (!next.delete(id)) next.add(id)
  folded.value = next
}

function pick(item: FolderMenuItem) {
  if (item.disabledReason) return
  menu.dismiss(true)
  emit('select', item.key)
}

function showTip(item: FolderMenuItem, event: Event) {
  tipFor.value = item.disabledReason ? item.key : null
  tipStart.value = (event.currentTarget as HTMLElement).getBoundingClientRect().right + TIP_ROOM > window.innerWidth
}
</script>

<template>
  <div class="nl-fmenu">
    <button
      type="button"
      class="nl-btn nl-btn--ghost nl-btn--xs nl-fmenu__btn"
      aria-haspopup="menu"
      :aria-expanded="!!menu.state.value"
      :aria-label="label"
      @click="menu.toggle(undefined, $event.currentTarget as HTMLElement)"
    >
      ⋯
    </button>
    <Teleport to="body">
      <div
        v-if="menu.state.value"
        ref="panel"
        class="nl-fmenu__panel"
        role="menu"
        :aria-label="label"
        :style="{ left: `${left}px`, top: `${top}px` }"
        @keydown="onKeydown"
      >
        <div v-for="s in sections" :key="s.id" class="nl-fmenu__branch">
          <button type="button" role="menuitem" tabindex="-1" class="nl-fmenu__head" :aria-expanded="!folded.has(s.id)" @click="toggle(s.id)">
            <ChevronRight v-if="folded.has(s.id)" aria-hidden="true" />
            <ChevronDown v-else aria-hidden="true" />
            {{ s.label }}
          </button>
          <div v-if="!folded.has(s.id)" class="nl-fmenu__items" role="group" :aria-label="s.label">
            <button
              v-for="item in s.items"
              :key="item.key"
              type="button"
              role="menuitem"
              tabindex="-1"
              class="nl-fmenu__item"
              :class="{ 'nl-fmenu__item--danger': item.danger }"
              :aria-disabled="item.disabledReason ? 'true' : undefined"
              :aria-describedby="item.disabledReason ? `${uid}-${item.key}` : undefined"
              @click="pick(item)"
              @pointerenter="showTip(item, $event)"
              @pointerleave="tipFor = null"
              @focus="showTip(item, $event)"
              @blur="tipFor = null"
            >
              {{ item.label }}
              <span
                v-if="item.disabledReason"
                :id="`${uid}-${item.key}`"
                v-show="tipFor === item.key"
                class="nl-fmenu__tip"
                :class="{ 'nl-fmenu__tip--start': tipStart }"
                aria-hidden="true"
              >{{ item.disabledReason }}</span>
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.nl-fmenu__btn { width: 24px; padding: 0; color: var(--ink-muted); font-size: 14px; }

.nl-fmenu__panel {
  position: fixed;
  z-index: var(--layer-menu);
  display: grid;
  min-width: 240px;
  padding: var(--space-1);
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-popover);
}

.nl-fmenu__head,
.nl-fmenu__item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 28px;
  padding: 0 var(--space-2);
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.nl-fmenu__head { color: var(--ink-muted); font-weight: 600; }
.nl-fmenu__head svg { flex: none; width: 14px; height: 14px; }

/* The guide line under the chevron ties the items to their branch. */
.nl-fmenu__items {
  display: grid;
  margin: 0 0 var(--space-1) 15px;
  padding-left: 8px;
  border-left: 1px solid var(--border);
}

.nl-fmenu__head:hover,
.nl-fmenu__item:hover:not([aria-disabled='true']) { background: var(--surface-0); }
.nl-fmenu__head:focus-visible,
.nl-fmenu__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.nl-fmenu__item--danger { color: var(--danger); }
.nl-fmenu__item[aria-disabled='true'] { color: var(--ink-disabled); cursor: not-allowed; }

.nl-fmenu__tip {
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
.nl-fmenu__tip--start { right: 100%; left: auto; margin-right: 6px; margin-left: 0; }
</style>
