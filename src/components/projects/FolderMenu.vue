<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ChevronDown, ChevronRight } from 'lucide-vue-next'

/**
 * The ⋯ menu of a folder box. Items sit in a tree: each section is a branch that can fold,
 * and its items hang under it. Colour is only for a danger item.
 */
export type FolderMenuItem = { key: string; label: string; danger?: boolean; disabled?: boolean; title?: string }
export type FolderMenuSection = { id: string; label: string; items: FolderMenuItem[] }

defineProps<{ label: string; sections: FolderMenuSection[] }>()
const emit = defineEmits<{ select: [key: string] }>()

const open = ref(false)
const folded = ref<Set<string>>(new Set())
const root = ref<HTMLElement | null>(null)

function toggle(id: string) {
  const next = new Set(folded.value)
  if (!next.delete(id)) next.add(id)
  folded.value = next
}

function pick(key: string) {
  open.value = false
  emit('select', key)
}

function onOutside(e: PointerEvent) {
  if (open.value && !root.value?.contains(e.target as Node)) open.value = false
}
onMounted(() => document.addEventListener('pointerdown', onOutside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside))
</script>

<template>
  <div ref="root" class="nl-fmenu">
    <button
      type="button"
      class="nl-btn nl-btn--ghost nl-btn--xs nl-fmenu__btn"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-label="label"
      @click="open = !open"
    >
      ⋯
    </button>
    <div v-if="open" class="nl-fmenu__panel" role="menu" @keydown.esc="open = false">
      <div v-for="s in sections" :key="s.id" class="nl-fmenu__branch">
        <button type="button" role="menuitem" class="nl-fmenu__head" :aria-expanded="!folded.has(s.id)" @click="toggle(s.id)">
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
            class="nl-fmenu__item"
            :class="{ 'nl-fmenu__item--danger': item.danger }"
            :disabled="item.disabled"
            :title="item.title"
            @click="pick(item.key)"
          >
            {{ item.label }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.nl-fmenu { position: relative; }
.nl-fmenu__btn { width: 24px; padding: 0; color: var(--ink-muted); font-size: 14px; }

.nl-fmenu__panel {
  position: absolute;
  right: 0;
  top: 100%;
  z-index: 20;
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
.nl-fmenu__item:hover:not(:disabled) { background: var(--surface-0); }
.nl-fmenu__head:focus-visible,
.nl-fmenu__item:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.nl-fmenu__item--danger { color: var(--danger); }
.nl-fmenu__item:disabled { color: var(--ink-muted); cursor: not-allowed; }
</style>
