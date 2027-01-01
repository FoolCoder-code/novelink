<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import EntityShape from '@/components/db/EntityShape.vue'
import { placePopup, visibleBox } from '@/composables/placePopup'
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
const listRef = ref<HTMLElement | null>(null)
const above = ref(false)

// Near the foot of its pane the list opens above the field, so the pane's edge or the status bar never hides it.
watch([showList, () => visible.value.length], async ([shown]) => {
  if (!shown) return
  await nextTick()
  const root = rootRef.value
  const list = listRef.value
  if (!root || !list) return
  above.value = placePopup(root.getBoundingClientRect(), { width: list.offsetWidth, height: list.offsetHeight }, visibleBox(root), 4).above
})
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
    <div
      class="nl-slot__box"
      :class="{ 'nl-relation--readonly': !editable, 'nl-relation--invalid': invalid }"
      :aria-disabled="disabled ? 'true' : undefined"
    >
      <span
        v-for="id in selectedIds"
        :key="id"
        class="nl-pill"
        :class="{ 'nl-relation__pill--missing': isMissing(id) }"
        :title="isMissing(id) ? id : undefined"
      >
        <EntityShape
          v-if="markOf(id)"
          :shape="markOf(id)?.shape ?? 'circle'"
          :color="markOf(id)?.color ?? ''"
          :label="markOf(id)?.name"
        />
        <button v-if="canOpen(id)" type="button" class="nl-relation__open" @click="openEntry(id)">{{ pillText(id) }}</button>
        <span v-else>{{ pillText(id) }}</span>
        <button
          v-if="editable && multiple"
          type="button"
          class="nl-pill__x"
          :aria-label="`${bilingual('移除', 'Remove')} ${pillText(id)}`"
          @click="removeId(id)"
        >
          <X aria-hidden="true" />
        </button>
      </span>
      <button
        v-if="editable && !multiple && selectedIds.length > 0"
        type="button"
        class="nl-btn nl-btn--xs nl-btn--ghost"
        @click="clearSingle"
      >
        {{ bilingual('清除', 'Clear') }}
      </button>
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
    </div>
    <div
      v-if="showList"
      :id="listboxId"
      ref="listRef"
      role="listbox"
      class="nl-relation__list"
      :class="{ 'nl-relation__list--above': above }"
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
        <EntityShape
          v-if="markOf(entry.id)"
          :shape="markOf(entry.id)?.shape ?? 'circle'"
          :color="markOf(entry.id)?.color ?? ''"
          :label="markOf(entry.id)?.name"
        />
        {{ entry.name }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.nl-relation {
  position: relative;
  min-width: 0;
  max-width: 100%;
}
.nl-relation .nl-pill {
  max-width: 100%;
  height: auto;
  min-height: 24px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.nl-relation--readonly {
  background: var(--surface-0);
  box-shadow: none;
}
.nl-relation--invalid {
  border-color: var(--danger);
}
.nl-relation__pill--missing {
  border-style: dashed;
  color: var(--ink-muted);
}
.nl-relation__open {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  text-decoration: underline;
  cursor: pointer;
}
.nl-relation__input {
  flex: 1 1 120px;
  min-width: 0;
  max-width: 100%;
  height: 24px;
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
}
.nl-relation__input::placeholder {
  color: var(--ink-muted);
}
.nl-relation__input:read-only {
  color: var(--ink-disabled);
}
.nl-relation__input:focus-visible,
.nl-relation__open:focus-visible,
.nl-pill__x:focus-visible,
.nl-relation__option:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.nl-relation__list {
  position: absolute;
  z-index: 10;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: 240px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  box-shadow: var(--shadow-popover);
  animation: nl-relation-in var(--dur-fast) var(--ease-out);
}
.nl-relation__list--above {
  top: auto;
  bottom: calc(100% + 4px);
}
.nl-relation__option {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  color: var(--ink);
  font-size: 13px;
  cursor: pointer;
}
.nl-relation__option[aria-selected='true'] {
  background: var(--surface-0);
}
@keyframes nl-relation-in {
  from {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .nl-relation__list {
    animation: none;
  }
}
</style>
