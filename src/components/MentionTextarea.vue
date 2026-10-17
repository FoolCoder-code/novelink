<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { listDerivedAliases } from '@/api/timeline'
import { resolveMention } from '@/api/mention'
import type { RelationLookup } from '@/components/slots/types'
import {
  formatMention,
  highlightSegments,
  mentionTriggerAt,
  spliceMention,
  type MentionTrigger,
  type TextSegment,
  type TokenState,
} from '@/db/mention'
import { useLabel } from '@/i18n/label'
import { useMentionResolution } from './useMentionResolution'

const props = defineProps<{
  modelValue: string
  inputId: string
  ariaLabel?: string
  disabled?: boolean
  invalid?: boolean
  lookup?: RelationLookup
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const label = useLabel()

interface PickItem {
  key: string
  label: string
  detail: string
  insert: string
}

const area = ref<HTMLTextAreaElement | null>(null)
const mirror = ref<HTMLDivElement | null>(null)
const wrap = ref<HTMLDivElement | null>(null)
const byRaw = useMentionResolution(computed(() => props.modelValue))

const focused = ref(false)

const segments = computed(() =>
  highlightSegments(props.modelValue, (raw): TokenState => {
    const found = byRaw.value[raw]
    if (!found) return 'pending'
    return found.status === 'resolved' ? 'resolved' : 'broken'
  }),
)

interface ShownSegment {
  text: string
  token?: NonNullable<TextSegment['token']>
  start: number
  end: number
}

/** Raw offsets let a click on the rendered text place the caret. Unfocused, resolved tokens show their display value. */
const shown = computed<ShownSegment[]>(() => {
  let start = 0
  return segments.value.map((seg) => {
    const end = start + seg.text.length
    const at = start
    start = end
    const resolved = seg.token && byRaw.value[seg.token.raw]
    const display = !focused.value && resolved?.status === 'resolved' ? resolved.display : seg.text
    return { text: display, token: seg.token, start: at, end }
  })
})
/** A trailing newline needs a glyph, or the mirror is one line short. */
const mirrorText = computed(() => (props.modelValue.endsWith('\n') ? ' ' : ''))

const listId = computed(() => `${props.inputId}-mentions`)
const optionId = (i: number) => `${props.inputId}-mention-${i}`
const open = ref(false)
const items = ref<PickItem[]>([])
const active = ref(0)
const pos = ref({ top: 0, left: 0 })
const pickerStyle = computed(() => ({ top: `${pos.value.top}px`, left: `${pos.value.left}px` }))
const activeId = computed(() => (open.value ? optionId(active.value) : undefined))

let trigger: MentionTrigger | null = null
let composing = false
let requestSeq = 0

/** Fits the height to the longer of the raw text and the rendered text. CSS max-height caps it. */
function grow() {
  const el = area.value
  if (!el) return
  el.style.height = 'auto'
  const rendered = mirror.value?.scrollHeight ?? 0
  el.style.height = `${Math.max(el.scrollHeight, rendered)}px`
}

function syncScroll() {
  if (area.value && mirror.value) mirror.value.scrollTop = area.value.scrollTop
}

/** Caret index in the raw text for a click on the rendered text. Tokens go to their end. */
function rawCaretAt(event: MouseEvent): number {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-start]')
  if (!target) return props.modelValue.length
  const start = Number(target.dataset.start)
  if (target.classList.contains('mt-token')) return Number(target.dataset.end)
  const range = document.caretRangeFromPoint?.(event.clientX, event.clientY)
  if (range && target.contains(range.startContainer)) return start + range.startOffset
  return Number(target.dataset.end)
}

/** Unfocused, a click edits the raw text at the clicked spot. */
function onMirrorDown(event: MouseEvent) {
  const el = area.value
  if (!el || focused.value) return
  event.preventDefault()
  const at = rawCaretAt(event)
  focused.value = true
  el.focus()
  el.setSelectionRange(at, at)
}

function onBlur() {
  close()
  focused.value = false
}

function close() {
  open.value = false
  trigger = null
  requestSeq++
}

/** Below the field, flipped above when that would leave the viewport, clamped to its width. */
function placePicker(width = 240, height = 240) {
  const field = wrap.value
  if (!field) return
  const box = field.getBoundingClientRect()
  const below = box.bottom + height > window.innerHeight
  const top = below ? -height - 4 : field.offsetHeight + 4
  const maxLeft = Math.max(0, window.innerWidth - box.left - width - 8)
  pos.value = { top, left: Math.min(0, maxLeft) }
}

async function suggestEntries(query: string): Promise<PickItem[]> {
  if (!props.lookup) return []
  const refs = await props.lookup.search(query, null)
  return refs.flatMap((r) =>
    r.handle
      ? [{ key: r.id, label: r.name, detail: `@${r.handle}`, insert: formatMention({ handle: r.handle }) }]
      : [],
  )
}

async function suggestAliases(handle: string, query: string): Promise<PickItem[]> {
  const found = await resolveMention(`@${handle}`)
  if (found.status !== 'resolved') return []
  const q = query.toLowerCase()
  const aliases = await listDerivedAliases(found.entryId)
  return aliases.flatMap((a) => {
    const key = `${a.head}:${a.otherHandle}`
    if (!key.toLowerCase().startsWith(q)) return []
    const detail = a.values.map((v) => v.text).join('、')
    return [{ key, label: key, detail, insert: formatMention({ handle, head: a.head, other: a.otherHandle }) }]
  })
}

async function refreshPicker(value: string, caret: number) {
  trigger = mentionTriggerAt(value, caret)
  if (!trigger) return close()
  const seq = ++requestSeq
  const current = trigger
  const found =
    current.handle === null ? await suggestEntries(current.query) : await suggestAliases(current.handle, current.query)
  if (seq !== requestSeq) return
  items.value = found
  active.value = 0
  open.value = found.length > 0
  if (open.value) placePicker()
}

function pick(i: number) {
  const el = area.value
  const item = items.value[i]
  if (!el || !item || !trigger) return
  const spliced = spliceMention(el.value, trigger, el.selectionStart, item.insert)
  close()
  el.value = spliced.text
  emit('update:modelValue', spliced.text)
  nextTick(() => {
    el.setSelectionRange(spliced.caret, spliced.caret)
    grow()
  })
}

function move(step: number) {
  const n = items.value.length
  if (n === 0) return
  active.value = (active.value + step + n) % n
}

function onKeydown(event: KeyboardEvent) {
  if (!open.value || event.isComposing) return
  if (event.key === 'ArrowDown') move(1)
  else if (event.key === 'ArrowUp') move(-1)
  else if (event.key === 'Enter' || event.key === 'Tab') pick(active.value)
  else if (event.key === 'Escape') close()
  else return
  event.preventDefault()
}

function onInput(event: Event) {
  const el = event.target as HTMLTextAreaElement
  focused.value = true
  emit('update:modelValue', el.value)
  grow()
  if (composing || (event as InputEvent).isComposing) return close()
  refreshPicker(el.value, el.selectionStart)
}

function onCompositionStart() {
  composing = true
  focused.value = true
  close()
}

function onCompositionEnd() {
  composing = false
}

watch(
  () => props.modelValue,
  () => nextTick(grow),
)
watch([focused, byRaw], () => nextTick(grow), { deep: true })
</script>

<template>
  <div ref="wrap" class="mt-field" :class="{ 'is-readonly': disabled, 'is-rendered': !focused }">
    <div ref="mirror" class="mt-mirror" aria-hidden="true" @mousedown="onMirrorDown">
      <template v-for="(seg, i) in shown" :key="i">
        <span
          v-if="seg.token"
          class="mt-token"
          :class="`is-${seg.token.state}`"
          :data-start="seg.start"
          :data-end="seg.end"
          :title="focused ? undefined : seg.token.raw"
          :aria-label="focused ? undefined : seg.token.raw"
          >{{ seg.text }}</span
        >
        <span v-else :data-start="seg.start" :data-end="seg.end">{{ seg.text }}</span>
      </template>{{ mirrorText }}
    </div>
    <textarea
      :id="inputId"
      :aria-label="ariaLabel"
      ref="area"
      class="nl-input nl-textarea"
      rows="3"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="open ? listId : undefined"
      :aria-activedescendant="activeId"
      :value="modelValue"
      :readonly="disabled"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-invalid="invalid ? 'true' : undefined"
      @input="onInput"
      @keydown="onKeydown"
      @scroll="syncScroll"
      @focus="focused = true"
      @blur="onBlur"
      @compositionstart="onCompositionStart"
      @compositionend="onCompositionEnd"
    />
    <ul
      v-if="open"
      :id="listId"
      role="listbox"
      class="mt-picker"
      :aria-label="label('提及條目', 'Mention entries')"
      :style="pickerStyle"
    >
      <li
        v-for="(item, i) in items"
        :id="optionId(i)"
        :key="item.key"
        role="option"
        class="mt-option"
        :class="{ 'is-active': i === active }"
        :aria-selected="i === active ? 'true' : 'false'"
        @mousedown.prevent="pick(i)"
      >
        <span>{{ item.label }}</span>
        <small>{{ item.detail }}</small>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.mt-field { position: relative; }
.mt-field.is-rendered .nl-input.nl-textarea { pointer-events: none; }
.mt-field.is-rendered .mt-mirror { pointer-events: auto; overflow-y: auto; cursor: text; }
.nl-input.nl-textarea {
  position: relative;
  z-index: 1;
  display: block;
  width: 100%;
  height: auto;
  min-height: 4.75rem;
  max-height: 20rem;
  padding: 6px 10px;
  line-height: 1.5;
  resize: none;
  overflow-y: auto;
  scrollbar-gutter: stable;
  background: transparent;
  color: transparent;
  caret-color: var(--ink);
}
.nl-input.nl-textarea[readonly] { background: transparent; }
.nl-input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
.nl-input[aria-invalid='true'] { border-color: var(--danger); }

.mt-mirror {
  position: absolute;
  inset: 0;
  z-index: 0;
  box-sizing: border-box;
  overflow: hidden;
  scrollbar-gutter: stable;
  padding: 6px 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: var(--surface-3);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  pointer-events: none;
}
.mt-field.is-readonly .mt-mirror { background: var(--surface-0); color: var(--ink-disabled); }
.mt-token { background: var(--accent-tint); color: var(--accent-text); border-radius: 3px; }
.mt-token.is-pending { background: var(--accent-tint); }
.mt-token.is-broken {
  background: transparent;
  color: var(--danger);
  text-decoration: underline dashed var(--danger);
  text-underline-offset: 3px;
}

.mt-picker {
  position: absolute;
  z-index: 10;
  box-sizing: border-box;
  width: 240px;
  max-height: 240px;
  margin: 0;
  padding: 4px;
  overflow-y: auto;
  list-style: none;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
}
.mt-option {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 8px;
  border-radius: var(--radius-xs);
  color: var(--ink);
  font-size: 13px;
  cursor: pointer;
}
.mt-option small { color: var(--ink-muted); font-size: 12px; }
.mt-option.is-active { background: var(--accent-tint); color: var(--accent-text); }
.mt-option:focus-visible { outline: 2px solid var(--focus-ring); }

@media (prefers-reduced-motion: reduce) {
  .mt-option { transition: none; }
}
</style>
