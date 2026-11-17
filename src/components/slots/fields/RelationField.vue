<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { colorVar } from '@/db/entityVisual'
import UiButton from '@/ui/UiButton.vue'
import UiFieldBox from '@/ui/UiFieldBox.vue'
import UiShapeMark from '@/ui/UiShapeMark.vue'
import UiTag from '@/ui/UiTag.vue'
import { useLabel } from '@/i18n/label'
import type { RelationOptions, Value } from '@/db/slots'
import type { EntryRef, FieldProps, TypeMark } from '../types'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()
const bilingual = useLabel()

const SEARCH_DELAY = 200

const rootRef = ref<HTMLElement | null>(null)
const query = ref('')
const isOpen = ref(false)
const results = ref<EntryRef[]>([])
const active = ref(0)
const seen = ref<Record<string, string>>({})

let timer: ReturnType<typeof setTimeout> | undefined
let requestSeq = 0

const multiple = computed(() => (props.options as RelationOptions).multiple)
const targetTypeId = computed(() => (props.options as RelationOptions).targetTypeId)
const anyType = computed(() => targetTypeId.value === null)
const editable = computed(() => !props.disabled && props.lookup !== undefined)

const selectedIds = computed(() => {
  const raw = props.modelValue
  const list = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? (raw as unknown[]) : []
  return [...new Set(list.filter((item): item is string => typeof item === 'string'))]
})

const visible = computed(() =>
  results.value.filter(
    (entry) =>
      !(multiple.value && selectedIds.value.includes(entry.id)) &&
      !(anyType.value && entry.id === props.lookup?.ownerId),
  ),
)
const showList = computed(() => editable.value && isOpen.value && visible.value.length > 0)
const activeIndex = computed(() => Math.min(active.value, Math.max(visible.value.length - 1, 0)))
const listboxId = computed(() => `${props.inputId}-listbox`)
const placeholder = computed(() => (editable.value ? bilingual('搜尋條目', 'Search') : ''))

function optionId(index: number): string {
  return `${props.inputId}-option-${index}`
}

function markOf(id: string): TypeMark | undefined {
  return anyType.value ? props.lookup?.typeOf?.(id) : undefined
}

function nameOf(id: string): string | undefined {
  return props.lookup?.names[id] ?? seen.value[id]
}

function pillText(id: string): string {
  if (!props.lookup) return id
  return nameOf(id) ?? bilingual('（找不到條目）', '(Entry not found)')
}

function isMissing(id: string): boolean {
  return props.lookup !== undefined && nameOf(id) === undefined
}

/** Inherited (disabled) relations stay inert, so their targets are not opened from here. */
function canOpen(id: string): boolean {
  return !props.disabled && props.lookup?.open !== undefined && !isMissing(id)
}

function openEntry(id: string) {
  props.lookup?.open?.(id)
}

function remember(entries: EntryRef[]) {
  if (entries.length === 0) return
  const next = { ...seen.value }
  for (const entry of entries) next[entry.id] = entry.name
  seen.value = next
}

async function runSearch() {
  const current = ++requestSeq
  if (!props.lookup) return
  let found: EntryRef[] = []
  try {
    found = await props.lookup.search(query.value, targetTypeId.value)
  } catch {
    found = []
  }
  if (current !== requestSeq) return
  remember(found)
  results.value = found
  active.value = 0
}

function scheduleSearch() {
  clearTimeout(timer)
  timer = setTimeout(() => void runSearch(), SEARCH_DELAY)
}

function onPointerDown(event: Event) {
  if (!rootRef.value?.contains(event.target as Node)) closeList()
}

function openList(immediate: boolean) {
  if (!editable.value) return
  if (!isOpen.value) {
    isOpen.value = true
    document.addEventListener('pointerdown', onPointerDown)
  }
  if (immediate) {
    clearTimeout(timer)
    void runSearch()
  }
}

function closeList() {
  isOpen.value = false
  document.removeEventListener('pointerdown', onPointerDown)
}

function onInput(event: Event) {
  if (!editable.value) return
  query.value = (event.target as HTMLInputElement).value
  openList(false)
  scheduleSearch()
}

function pick(entry: EntryRef) {
  if (!editable.value) return
  remember([entry])
  if (multiple.value) emit('update:modelValue', [...selectedIds.value, entry.id])
  else emit('update:modelValue', entry.id)
  clearTimeout(timer)
  requestSeq += 1
  query.value = ''
  results.value = []
  closeList()
}

function removeId(id: string) {
  if (!editable.value) return
  emit('update:modelValue', selectedIds.value.filter((item) => item !== id))
}

function clearSingle() {
  if (!editable.value) return
  emit('update:modelValue', null)
}

function onKeydown(event: KeyboardEvent) {
  if (!editable.value || event.isComposing || event.keyCode === 229) return
  const count = visible.value.length
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!isOpen.value) {
      openList(true)
    } else if (count > 0) {
      const step = event.key === 'ArrowDown' ? 1 : -1
      active.value = (activeIndex.value + step + count) % count
    }
  } else if (event.key === 'Enter') {
    const entry = visible.value[activeIndex.value]
    if (showList.value && entry) {
      event.preventDefault()
      pick(entry)
    }
  } else if (event.key === 'Escape' && isOpen.value) {
    event.preventDefault()
    closeList()
  }
}

onBeforeUnmount(() => {
  clearTimeout(timer)
  document.removeEventListener('pointerdown', onPointerDown)
})
</script>

<template>
  <div ref="rootRef" class="nl-relation" :inert="disabled || undefined">
    <UiFieldBox :invalid="invalid" :disabled="disabled || !editable">
      <UiTag
        v-for="id in selectedIds"
        :key="id"
        wrap
        class="nl-pill"
        :class="{ 'nl-relation__pill--missing': isMissing(id) }"
        :title="isMissing(id) ? id : undefined"
        :remove-label="editable && multiple ? `${bilingual('移除', 'Remove')} ${pillText(id)}` : undefined"
        @remove="removeId(id)"
      >
        <UiShapeMark
          v-if="markOf(id)"
          :shape="markOf(id)?.shape ?? 'circle'"
          :color="colorVar(markOf(id)?.color ?? '')"
          :label="markOf(id)?.name"
        />
        <button v-if="canOpen(id)" type="button" class="nl-relation__open" @click="openEntry(id)">{{ pillText(id) }}</button>
        <span v-else>{{ pillText(id) }}</span>
      </UiTag>
      <UiButton v-if="editable && !multiple && selectedIds.length > 0" variant="ghost" @click="clearSingle">
        {{ bilingual('清除', 'Clear') }}
      </UiButton>
      <input
        :id="inputId"
        class="nl-relation__input"
        :aria-label="ariaLabel"
        type="text"
        role="combobox"
        autocomplete="off"
        :placeholder="placeholder"
        :value="query"
        :readonly="!editable"
        :aria-expanded="showList ? 'true' : 'false'"
        :aria-controls="showList ? listboxId : undefined"
        aria-autocomplete="list"
        :aria-activedescendant="showList ? optionId(activeIndex) : undefined"
        :aria-invalid="invalid ? 'true' : undefined"
        @input="onInput"
        @click="openList(true)"
        @keydown="onKeydown"
      />
    </UiFieldBox>
    <div
      v-if="showList"
      :id="listboxId"
      role="listbox"
      class="nl-relation__list"
      :aria-labelledby="inputId"
      :aria-label="ariaLabel"
    >
      <div
        v-for="(entry, index) in visible"
        :id="optionId(index)"
        :key="entry.id"
        role="option"
        class="nl-relation__option"
        :aria-selected="index === activeIndex ? 'true' : 'false'"
        @click="pick(entry)"
        @mousemove="active = index"
      >
        <UiShapeMark
          v-if="markOf(entry.id)"
          :shape="markOf(entry.id)?.shape ?? 'circle'"
          :color="colorVar(markOf(entry.id)?.color ?? '')"
          :label="markOf(entry.id)?.name"
        />
        {{ entry.name }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.nl-relation { position: relative; min-width: 0; max-width: 100%; }
.nl-relation__pill--missing { border-style: dashed; color: var(--cat-sub); }
.nl-relation__open { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; text-decoration: underline; cursor: pointer; }
.nl-relation__input { flex: 1 1 120px; min-width: 0; max-width: 100%; height: 24px; padding: 0 var(--cat-space-1); border: 0; background: transparent; color: var(--cat-ink); font: 400 var(--cat-text-md) / 1 var(--cat-font-sans); }
.nl-relation__input::placeholder { color: var(--cat-sub); }
.nl-relation__input:read-only { color: var(--cat-sub); }
.nl-relation__input:focus-visible { outline: none; }
.nl-relation__open:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.nl-relation__list {
  position: absolute;
  z-index: 10;
  top: calc(100% + var(--cat-space-1));
  left: 0;
  right: 0;
  max-height: 240px;
  overflow-y: auto;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
}
.nl-relation__option { display: flex; align-items: center; gap: var(--cat-space-2); padding: var(--cat-space-2) var(--cat-space-3); font: 400 var(--cat-text-md) / 1.3 var(--cat-font-sans); cursor: pointer; }
.nl-relation__option + .nl-relation__option { border-top: 1px solid var(--cat-line-soft); }
.nl-relation__option[aria-selected='true'] { background: var(--cat-sel); color: var(--cat-sel-ink); }
</style>
