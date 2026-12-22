<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import EntityShape from '@/components/db/EntityShape.vue'
import { useLabel } from '@/i18n/label'

/** Picks one entry type or none. A native select cannot show the shapes. */
const model = defineModel<string | null>({ required: true })
const props = defineProps<{ types: { id: string; name: string; shape: string; color: string }[]; label: string }>()

const text = useLabel()
const uid = useId()
const open = ref(false)
/** The option that the keyboard is on. */
const at = ref(0)
const list = ref<HTMLElement | null>(null)

const options = computed(() => [{ id: null, name: text('無', 'None'), shape: '', color: '' }, ...props.types])
const picked = computed(() => options.value.find((option) => option.id === model.value) ?? options.value[0])

function show() {
  at.value = options.value.indexOf(picked.value)
  open.value = true
}

function pick(index: number) {
  model.value = options.value[index].id
  open.value = false
}

function onKeydown(event: KeyboardEvent) {
  const last = options.value.length - 1
  if (!open.value) {
    if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) return
    event.preventDefault()
    return show()
  }
  if (event.key === 'Tab') return void (open.value = false)
  const next = { ArrowDown: Math.min(last, at.value + 1), ArrowUp: Math.max(0, at.value - 1), Home: 0, End: last }[event.key]
  if (next !== undefined) at.value = next
  else if (event.key === 'Enter' || event.key === ' ') pick(at.value)
  else if (event.key === 'Escape') open.value = false
  else return
  event.preventDefault()
  // Escape would also let go of the selected node.
  event.stopPropagation()
  void nextTick(() => list.value?.children[at.value]?.scrollIntoView?.({ block: 'nearest' }))
}
</script>

<template>
  <div class="type-select">
    <button
      type="button"
      role="combobox"
      class="nl-input type-select__button"
      aria-haspopup="listbox"
      :aria-label="`${label}：${picked.name}`"
      :aria-expanded="open"
      :aria-controls="open ? uid : undefined"
      :aria-activedescendant="open ? `${uid}-${at}` : undefined"
      @click="open ? (open = false) : show()"
      @keydown="onKeydown"
      @blur="open = false"
    >
      <EntityShape v-if="picked.shape" :shape="picked.shape" :color="picked.color" />
      <span class="type-select__name">{{ picked.name }}</span>
      <ChevronDown :size="14" aria-hidden="true" />
    </button>
    <!-- The button keeps the focus, so a press on the list must not take it. -->
    <ul v-if="open" :id="uid" ref="list" class="type-select__list" role="listbox" :aria-label="label" @mousedown.prevent>
      <li
        v-for="(option, i) in options"
        :id="`${uid}-${i}`"
        :key="option.id ?? ''"
        role="option"
        class="type-select__option"
        :class="{ 'type-select__option--at': i === at }"
        :aria-selected="option === picked"
        @mousemove="at = i"
        @click="pick(i)"
      >
        <EntityShape v-if="option.shape" :shape="option.shape" :color="option.color" />
        <span class="type-select__name" :title="option.name">{{ option.name }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.type-select { position: relative; min-width: 0; margin-top: 4px; }
.type-select__button { display: flex; align-items: center; gap: var(--space-2); box-sizing: border-box; width: 100%; min-width: 0; cursor: pointer; }
.type-select__name { flex: 1; min-width: 0; overflow: hidden; text-align: left; text-overflow: ellipsis; white-space: nowrap; }
.type-select__list {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  left: 0;
  z-index: 2;
  max-height: 276px;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  box-shadow: var(--shadow-md);
  list-style: none;
}
.type-select__option { display: flex; align-items: center; gap: var(--space-2); height: 32px; padding: 0 8px; border-radius: var(--radius-sm); font-size: 13px; color: var(--ink); cursor: pointer; }
.type-select__option--at { background: var(--surface-0); }
.type-select__option[aria-selected='true'] { background: var(--accent-tint); color: var(--accent-text); }
.type-select__option--at[aria-selected='true'] { outline: 1px solid var(--focus-ring); outline-offset: -1px; }
</style>
