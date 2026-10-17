<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { listDerivedAliases } from '@/api/timeline'
import { resolveMention } from '@/api/mention'
import type { RelationLookup } from '@/components/slots/types'
import { mentionTriggerAt, type MentionTrigger } from '@/db/mention'
import { labelNow, useLabel } from '@/i18n/label'
import {
  anchorAt,
  applyEdit,
  diffEdit,
  fromStored,
  insertMention,
  mapOffset,
  refKey,
  relabelAnchors,
  retargetAnchor,
  stripStray,
  toStored,
  type AnchoredText,
  type Edit,
  type MentionRef,
  type Placeholders,
  type ResolvedMention,
} from '@/mention/anchors'
import { useToastStore } from '@/stores/toast'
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
  ref: MentionRef
  text: string
}

interface AnchorOption {
  key: string
  text: string
  detail: string
  ref: MentionRef
}

interface AnchorMenu {
  index: number
  title: string
  current: string
  options: AnchorOption[]
}

interface Span {
  text: string
  start: number
  end: number
  anchor: boolean
  missing: boolean
}

const area = ref<HTMLTextAreaElement | null>(null)
const mirror = ref<HTMLDivElement | null>(null)
const wrap = ref<HTMLDivElement | null>(null)
const placeholders = computed<Placeholders>(() => ({
  pending: label('〔解析中〕', '〔Resolving〕'),
  entryMissing: label('〔已刪除條目〕', '〔Entry removed〕'),
  aliasMissing: label('〔已刪除別名〕', '〔Alias removed〕'),
}))
const byKey = useMentionResolution(computed(() => props.modelValue))

/** The display text and its anchors. The textarea value is written from `model.display`, never bound with :value. */
const model = ref<AnchoredText>({ display: '', anchors: [] })
/** The last stored string this field emitted or loaded. A prop equal to it is our own echo. */
let emitted: string | null = null
const focused = ref(false)

const spans = computed<Span[]>(() => {
  const { display, anchors } = model.value
  const out: Span[] = []
  const plain = (start: number, end: number) => ({
    text: display.slice(start, end),
    start,
    end,
    anchor: false,
    missing: false,
  })
  let cursor = 0
  for (const a of anchors) {
    if (a.start > cursor) out.push(plain(cursor, a.start))
    out.push({
      text: display.slice(a.start, a.start + a.length),
      start: a.start,
      end: a.start + a.length,
      anchor: true,
      missing: a.missing,
    })
    cursor = a.start + a.length
  }
  if (cursor < display.length) out.push(plain(cursor, display.length))
  return out
})
/** A trailing newline needs a glyph, or the mirror is one line short. */
const mirrorText = computed(() => (model.value.display.endsWith('\n') ? ' ' : ''))

const listId = computed(() => `${props.inputId}-mentions`)
const optionId = (i: number) => `${props.inputId}-mention-${i}`
const open = ref(false)
const items = ref<PickItem[]>([])
const active = ref(0)
const menu = ref<AnchorMenu | null>(null)
const pos = ref({ top: 0, left: 0 })
const pickerStyle = computed(() => ({ top: `${pos.value.top}px`, left: `${pos.value.left}px` }))
const activeId = computed(() => (open.value ? optionId(active.value) : undefined))

let trigger: MentionTrigger | null = null
let composing = false
let relabelDeferred = false
let requestSeq = 0
let menuSeq = 0

/** Loads a stored string. Called when the prop changes from outside this field. */
function loadStored(stored: string) {
  model.value = fromStored(stored, byKey.value, placeholders.value)
  emitted = stored
  writeArea(model.value.display)
}

/** Writes display text into the textarea as one minimal range change, so native undo and selection survive. */
function writeArea(text: string, caret?: number) {
  const el = area.value
  if (!el) return
  const selStart = el.selectionStart
  const selEnd = el.selectionEnd
  let edit: Edit | null = null
  if (el.value !== text) {
    edit = diffEdit(el.value, text)
    el.setRangeText(text.slice(edit.start, edit.newEnd), edit.start, edit.oldEnd, 'preserve')
  }
  if (caret !== undefined) el.setSelectionRange(caret, caret)
  else if (edit && document.activeElement === el) el.setSelectionRange(mapOffset(edit, selStart), mapOffset(edit, selEnd))
}

/** Folds the textarea value into the model and emits the stored string when it changed. Returns the caret in display text. */
function applyTyped(raw: string, caret: number): number {
  model.value = applyEdit(model.value, raw, caret)
  const at = stripStray(raw.slice(0, caret)).length
  if (raw !== model.value.display) writeArea(model.value.display, at)
  emitStored()
  return at
}

function emitStored() {
  const stored = toStored(model.value.display, model.value.anchors)
  if (stored === emitted) return
  emitted = stored
  emit('update:modelValue', stored)
}

function relabelNow() {
  model.value = relabelAnchors(model.value, byKey.value, placeholders.value)
  writeArea(model.value.display)
  nextTick(grow)
}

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

/** Caret index in the display text for a click on the mirror. Plain text maps to its end when the browser cannot say. */
function caretAt(event: MouseEvent): number {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-start]')
  if (!target) return model.value.display.length
  const start = Number(target.dataset.start)
  const range = document.caretRangeFromPoint?.(event.clientX, event.clientY)
  if (range && target.contains(range.startContainer)) return start + range.startOffset
  return target.classList.contains('mt-token') ? start : Number(target.dataset.end)
}

/** Unfocused, a click focuses the field at the clicked spot. A click on an anchor opens its alias menu. */
function onMirrorDown(event: MouseEvent) {
  const el = area.value
  if (!el || focused.value) return
  event.preventDefault()
  const at = caretAt(event)
  focused.value = true
  el.focus()
  el.setSelectionRange(at, at)
  const index = anchorAt(model.value, at)
  if (index >= 0) openMenu(index)
}

function onAreaClick() {
  const el = area.value
  if (!el || el.selectionStart !== el.selectionEnd) return
  const index = anchorAt(model.value, el.selectionStart)
  if (index >= 0) openMenu(index)
  else closeMenu()
}

function onBlur(event: FocusEvent) {
  const next = event.relatedTarget as Node | null
  if (menu.value && next && wrap.value?.contains(next)) return
  close()
  closeMenu()
  focused.value = false
}

function close() {
  open.value = false
  trigger = null
  requestSeq++
}

function closeMenu() {
  menu.value = null
  menuSeq++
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
    r.handle ? [{ key: r.id, label: r.name, detail: `@${r.handle}`, ref: { entryId: r.id }, text: r.name }] : [],
  )
}

async function suggestAliases(handle: string, query: string): Promise<PickItem[]> {
  const found = await resolveMention(`@${handle}`)
  if (found.status !== 'resolved') return []
  const q = query.toLowerCase()
  const aliases = await listDerivedAliases(found.entryId)
  return aliases.flatMap((a) => {
    const key = `${a.head}:${a.otherHandle}`
    const first = a.values[0]
    if (!first || !key.toLowerCase().startsWith(q)) return []
    const detail = a.values.map((v) => v.text).join('、')
    const ref = { entryId: found.entryId, relationId: a.relationId, idx: 1 }
    return [{ key, label: key, detail, ref, text: first.text }]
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

/** Replaces the typed trigger with an anchor for the chosen item. */
function pick(i: number) {
  const el = area.value
  const item = items.value[i]
  const current = trigger
  if (!el || !item || !current) return
  const at = el.selectionStart
  close()
  model.value = insertMention(model.value, { start: current.start, end: at }, item.ref, item.text)
  writeArea(model.value.display, current.start + item.text.length)
  emitStored()
  nextTick(grow)
}

/** Lists the entry's own name and its relation aliases, one option per value. */
async function openMenu(index: number) {
  const a = model.value.anchors[index]
  if (!a) return
  const seq = ++menuSeq
  const holder = a.ref.entryId
  const r: ResolvedMention | undefined = byKey.value[refKey(a.ref)]
  const name = r?.name || model.value.display.slice(a.start, a.start + a.length)
  const options: AnchorOption[] = [
    { key: refKey({ entryId: holder }), text: name, detail: label('主要', 'Primary'), ref: { entryId: holder } },
  ]
  try {
    for (const alias of await listDerivedAliases(holder)) {
      alias.values.forEach((v, i) => {
        const ref = { entryId: holder, relationId: alias.relationId, idx: i + 1 }
        const detail = `${label('關係', 'Relation')}:${alias.otherHandle}`
        options.push({ key: refKey(ref), text: v.text, detail, ref })
      })
    }
  } catch (e) {
    useToastStore().pushError(e, labelNow('無法讀取別名', 'Could not load aliases'))
  }
  if (seq !== menuSeq) return
  menu.value = { index, title: label(`引用 ${name}`, `Mention ${name}`), current: refKey(a.ref), options }
  placePicker(260, 240)
}

/** Points the anchor at the chosen reference and its text. */
function choose(option: AnchorOption) {
  const m = menu.value
  if (!m) return
  closeMenu()
  model.value = retargetAnchor(model.value, m.index, option.ref, option.text)
  writeArea(model.value.display)
  emitStored()
  nextTick(grow)
}

function move(step: number) {
  const n = items.value.length
  if (n === 0) return
  active.value = (active.value + step + n) % n
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (menu.value && event.key === 'Escape') {
    closeMenu()
    event.preventDefault()
    return
  }
  if (!open.value) return
  if (event.key === 'ArrowDown') move(1)
  else if (event.key === 'ArrowUp') move(-1)
  else if (event.key === 'Enter' || event.key === 'Tab') pick(active.value)
  else if (event.key === 'Escape') close()
  else return
  event.preventDefault()
}

/**
 * Outside composition, each input is applied at once. Browser undo arrives the same way, and an undo that
 * restores a dropped anchor's text leaves that text plain (known limit).
 */
function onInput(event: Event) {
  const el = event.target as HTMLTextAreaElement
  focused.value = true
  if (composing || (event as InputEvent).isComposing) return close()
  closeMenu()
  const at = applyTyped(el.value, el.selectionStart)
  grow()
  refreshPicker(model.value.display, at)
}

function onCompositionStart() {
  composing = true
  focused.value = true
  close()
}

/** IME text is applied once, here. The value is not rewritten during composition. */
function onCompositionEnd() {
  composing = false
  const el = area.value
  if (el) refreshPicker(model.value.display, applyTyped(el.value, el.selectionStart))
  if (relabelDeferred) {
    relabelDeferred = false
    relabelNow()
  }
}

watch(
  () => props.modelValue,
  (value) => {
    if (composing || value === emitted) return
    loadStored(value)
  },
  { immediate: true },
)
watch(byKey, () => {
  if (composing) relabelDeferred = true
  else relabelNow()
})
watch(model, () => nextTick(grow))
watch(focused, () => nextTick(grow))
onMounted(() => {
  writeArea(model.value.display)
  grow()
})
</script>

<template>
  <div ref="wrap" class="mt-field" :class="{ 'is-readonly': disabled, 'is-rendered': !focused }">
    <div ref="mirror" class="mt-mirror" aria-hidden="true" @mousedown="onMirrorDown">
      <template v-for="(seg, i) in spans" :key="i">
        <span
          v-if="seg.anchor"
          class="mt-token"
          :class="{ 'is-missing': seg.missing }"
          :data-start="seg.start"
          :data-end="seg.end"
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
      :readonly="disabled"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-invalid="invalid ? 'true' : undefined"
      @input="onInput"
      @keydown="onKeydown"
      @click="onAreaClick"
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
    <div
      v-if="menu"
      class="mt-menu"
      role="dialog"
      :aria-label="menu.title"
      :style="pickerStyle"
      @mousedown.prevent
      @keydown.esc="closeMenu"
    >
      <p class="mt-menu__title">{{ menu.title }}</p>
      <div role="radiogroup" :aria-label="menu.title">
        <label
          v-for="opt in menu.options"
          :key="opt.key"
          class="mt-radio"
          :class="{ 'is-checked': opt.key === menu.current }"
        >
          <input
            type="radio"
            :name="`${inputId}-anchor`"
            :value="opt.key"
            :checked="opt.key === menu.current"
            @change="choose(opt)"
          />
          <span>{{ opt.text }}</span>
          <small>{{ opt.detail }}</small>
        </label>
      </div>
      <p class="mt-menu__note">{{ label('只影響此處引用,匯出時顯示所選別名。', 'Only this mention changes. Export shows the chosen alias.') }}</p>
    </div>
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
.mt-token {
  background: var(--accent-tint);
  color: var(--accent-text);
  text-decoration: underline dotted var(--accent-text);
  text-underline-offset: 3px;
  border-radius: 3px;
}
.mt-token.is-missing {
  background: transparent;
  color: var(--danger);
  text-decoration: underline dashed var(--danger);
}

.mt-picker,
.mt-menu {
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
.mt-menu { width: 260px; }
.mt-menu__title { margin: 4px 8px; color: var(--ink); font-size: 13px; font-weight: 600; }
.mt-menu__note { margin: 4px 8px; color: var(--ink-muted); font-size: 12px; }
.mt-radio {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: var(--radius-xs);
  color: var(--ink);
  font-size: 13px;
  cursor: pointer;
}
.mt-radio.is-checked { background: var(--accent-tint); color: var(--accent-text); }
.mt-radio small { margin-left: auto; color: var(--ink-muted); font-size: 12px; }
.mt-radio input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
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
