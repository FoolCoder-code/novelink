<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { convertLiteralMentions, resolveMention, resolveMentionIds, type IdResolution } from '@/api/mention'
import { listEntrySummaries, type EntrySummary } from '@/api/summary'
import { listDerivedAliases, type DerivedAlias } from '@/api/timeline'
import './mentionStyle.css'
import { mentionTriggerAt, type MentionTrigger } from '@/db/mention'
import { labelNow, useLabel } from '@/i18n/label'
import {
  anchorAt,
  applyEdit,
  diffEdit,
  fromStored,
  insertMention,
  mapOffset,
  mentionRefs,
  refKey,
  replaceToken,
  storedParts,
  stripStray,
  toStored,
  type Anchor,
  type AnchoredText,
  type Edit,
  type MentionRef,
  type Placeholders,
  type ResolvedMention,
} from '@/mention/anchors'
import { gapsOf, literalOf, storedOf } from '@/mention/literal'
import { pickerAction } from '@/mention/pickerKeys'
import { useToastStore } from '@/stores/toast'
import { currentParagraphRange } from '@/write/currentParagraph'
import { useMentionResolution } from './useMentionResolution'

const props = defineProps<{
  modelValue: string
  inputId: string
  ariaLabel?: string
  disabled?: boolean
  invalid?: boolean
  /** `prose` drops the field frame and grows with the text. Edits reach the parent as they are typed. */
  variant?: 'field' | 'prose'
  /** Dims every paragraph but the caret's while editing. Used by focus mode. */
  focusParagraph?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const label = useLabel()

/** The stage that follows a picked item. Keys come after an entry; values come after a key. */
type Next = { stage: 'keys'; handle: string; ref: MentionRef } | { stage: 'values'; handle: string; key: string }

interface PickItem {
  key: string
  label: string
  detail: string
  /** Literal text that replaces the trigger. */
  text: string
  /** Choosing the item without `next` finishes the mention as an anchor on this reference. */
  ref?: MentionRef
  next?: Next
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
  dim?: boolean
}

interface TextRange {
  start: number
  end: number
}

interface Literal {
  /** Null when the reference has no literal form, for example a removed entry. */
  text: string | null
  /** Text shown in the rendered view for the reference. */
  shown: string
}

const area = ref<HTMLTextAreaElement | null>(null)
const mirror = ref<HTMLDivElement | null>(null)
const wrap = ref<HTMLDivElement | null>(null)
const menuEl = ref<HTMLDivElement | null>(null)
const placeholders = computed<Placeholders>(() => ({
  pending: label('〔解析中〕', '〔Resolving〕'),
  entryMissing: label('〔已刪除條目〕', '〔Entry removed〕'),
  aliasMissing: label('〔已刪除別名〕', '〔Alias removed〕'),
}))

/** The stored string. Changes from the parent or from our own commit. */
const stored = ref(props.modelValue)
const byKey = useMentionResolution(stored)
const rendered = computed(() => fromStored(stored.value, byKey.value, placeholders.value))

/** While editing, the textarea shows the literal form. `model` is that text with the token ranges as anchors. */
const editing = ref(false)
const model = ref<AnchoredText>({ display: '', anchors: [] })
/** Literal text when editing began. A blur with the same text stores nothing. */
let baseline = ''
let pendingOffset: number | undefined
let entrySeq = 0
let composing = false
let committing = false

/** Caret offset in the literal text. Kept in step with the textarea by `syncCaret`. */
const caret = ref(0)
const dimming = computed(() => props.focusParagraph === true && editing.value)

/** The literal text split around the caret's paragraph: the lit middle, the dim rest. */
function dimSpans(text: string): Span[] {
  const lit = currentParagraphRange(text, caret.value)
  const parts = [
    { start: 0, end: lit.start, dim: true },
    { start: lit.start, end: lit.end, dim: false },
    { start: lit.end, end: text.length, dim: true },
  ]
  return parts
    .filter((part) => part.end > part.start)
    .map((part) => ({ text: text.slice(part.start, part.end), ...part, anchor: false, missing: false }))
}

const spans = computed<Span[]>(() => {
  if (dimming.value) return dimSpans(model.value.display)
  const { display, anchors } = rendered.value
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
const mirrorText = computed(() => ((dimming.value ? model.value.display : rendered.value.display).endsWith('\n') ? ' ' : ''))

const listId = computed(() => `${props.inputId}-mentions`)
const optionId = (i: number) => `${props.inputId}-mention-${i}`
const open = ref(false)
const items = ref<PickItem[]>([])
const active = ref(0)
const menu = ref<AnchorMenu | null>(null)
const pos = ref({ top: 0, left: 0 })
const pickerStyle = computed(() => ({ top: `${pos.value.top}px`, left: `${pos.value.left}px` }))
const activeId = computed(() => (open.value ? optionId(active.value) : undefined))

/** The `@` to caret range the picker replaces. Null when no picker is open. */
let pickRange: TextRange | null = null
let requestSeq = 0
let menuSeq = 0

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

/** Folds the textarea value into the edit model. Returns the caret in model text. */
function applyTyped(raw: string, caret: number): number {
  model.value = applyEdit(model.value, raw, caret)
  const at = stripStray(raw.slice(0, caret)).length
  if (raw !== model.value.display) writeArea(model.value.display, at)
  return at
}

function commitStored(next: string) {
  if (next === stored.value) return
  stored.value = next
  emit('update:modelValue', next)
}

/** Prose reports each edit at once. Literal `@` text stays literal until blur converts it. */
function syncProse() {
  if (props.variant === 'prose') commitStored(toStored(model.value.display, model.value.anchors))
}

/** Fits the height to the longer of the raw text and the rendered text. CSS max-height caps it. */
function grow() {
  const el = area.value
  if (!el) return
  el.style.height = 'auto'
  const shown = editing.value ? 0 : mirror.value?.scrollHeight ?? 0
  el.style.height = `${Math.max(el.scrollHeight, shown)}px`
}

function syncScroll() {
  if (area.value && mirror.value) mirror.value.scrollTop = area.value.scrollTop
}

function syncCaret() {
  if (area.value) caret.value = area.value.selectionStart
}

/** Rendered offset for a click on the mirror. Plain text maps to its end when the browser cannot say. */
function caretAt(event: MouseEvent): number {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-start]')
  if (!target) return rendered.value.display.length
  const start = Number(target.dataset.start)
  const range = document.caretRangeFromPoint?.(event.clientX, event.clientY)
  if (range && target.contains(range.startContainer)) return start + range.startOffset
  return target.classList.contains('mt-token') ? start : Number(target.dataset.end)
}

/** A click on a mention opens its alias menu. A click anywhere else starts editing at that spot. */
function onMirrorDown(event: MouseEvent) {
  if (props.disabled) return
  event.preventDefault()
  const at = caretAt(event)
  const index = anchorAt(rendered.value, at)
  if (index >= 0) {
    void openMenu(index)
    return
  }
  pendingOffset = at
  area.value?.focus()
}

function onFocus() {
  void beginEdit()
}

/** Shows the literal form. Resolves each reference first, so the text names the current handles and keys. */
async function beginEdit() {
  if (editing.value || props.disabled) return
  closeMenu()
  const seq = ++entrySeq
  const at = pendingOffset
  pendingOffset = undefined
  let next: { model: AnchoredText; caret?: number }
  try {
    next = await editModel(at)
  } catch (e) {
    useToastStore().pushError(e, labelNow('無法讀取提及', 'Could not load mentions'))
    next = { model: { display: rendered.value.display, anchors: rendered.value.anchors } }
  }
  if (seq !== entrySeq || props.disabled) return
  model.value = next.model
  baseline = next.model.display
  editing.value = true
  writeArea(next.model.display, next.caret)
  syncCaret()
  grow()
}

/**
 * The literal form of the stored text, with each token's literal as an anchor. The anchors keep a token exact
 * on blur, even when text sits next to it: the backend cannot split `@handle` from a CJK word after it.
 */
async function editModel(at?: number): Promise<{ model: AnchoredText; caret?: number }> {
  const source = stored.value
  const literals = await literalsFor(mentionRefs(source))
  const shown = rendered.value.anchors
  const anchors: Anchor[] = []
  let display = ''
  let renderedAt = 0
  let refIndex = 0
  let caret: number | undefined
  for (const part of storedParts(source)) {
    if ('text' in part) {
      if (caret === undefined && at !== undefined && at >= renderedAt && at <= renderedAt + part.text.length) {
        caret = display.length + at - renderedAt
      }
      display += part.text
      renderedAt += part.text.length
      continue
    }
    const width = shown[refIndex++]?.length ?? 0
    const lit = literals.get(refKey(part.ref)) ?? { text: null, shown: '' }
    const text = lit.text ?? lit.shown
    if (caret === undefined && at !== undefined && at >= renderedAt && at <= renderedAt + width) {
      caret = at < renderedAt + width / 2 ? display.length : display.length + text.length
    }
    anchors.push({ start: display.length, length: text.length, ref: part.ref, missing: false })
    display += text
    renderedAt += width
  }
  return { model: { display, anchors }, caret }
}

async function literalsFor(refs: MentionRef[]): Promise<Map<string, Literal>> {
  const out = new Map<string, Literal>()
  if (refs.length === 0) return out
  const results = await resolveMentionIds(refs)
  const holders = [...new Set(refs.flatMap((r) => (r.aliasValueId ? [r.entryId] : [])))]
  const aliases = new Map<string, DerivedAlias[]>()
  for (const id of holders) aliases.set(id, await listDerivedAliases(id))
  refs.forEach((ref, i) => out.set(refKey(ref), literalFor(ref, results[i], aliases.get(ref.entryId) ?? [])))
  return out
}

function literalFor(ref: MentionRef, r: IdResolution, aliases: DerivedAlias[]): Literal {
  const p = placeholders.value
  const shown = r.displayText || (r.status === 'ok' ? r.name || p.pending : r.status === 'entryMissing' ? p.entryMissing : p.aliasMissing)
  if (r.status !== 'ok' || !r.handle) return { text: null, shown }
  if (!ref.aliasValueId) return { text: literalOf(r.handle), shown }
  const id = ref.aliasValueId
  const alias = aliases.find((a) => a.valueIds.includes(id))
  if (!alias) return { text: null, shown }
  const idx = alias.valueIds.indexOf(id) + 1
  return { text: literalOf(r.handle, { head: alias.head, other: alias.otherHandle, idx }), shown }
}

/** An anchor that a colon follows is the start of a longer literal, so it reverts to text and converts with the rest. */
function unanchorBeforeColon(model: AnchoredText): AnchoredText {
  const anchors = model.anchors.filter((a) => !/^[:：]/.test(model.display.slice(a.start + a.length)))
  return { display: model.display, anchors }
}

/** Stored text for the edited literal. Each run converts on its own, and anchors keep their tokens. */
async function storeFrom(snapshot: AnchoredText): Promise<string> {
  const edited = unanchorBeforeColon(snapshot)
  const runs = gapsOf(edited).map((run) => stripStray(run))
  try {
    const converted = runs.some((run) => run.includes('@')) ? await convertLiteralMentions(runs) : runs
    return storedOf(converted, edited.anchors)
  } catch (e) {
    useToastStore().pushError(e, labelNow('無法儲存提及', 'Could not save mentions'))
    return storedOf(runs, edited.anchors)
  }
}

/** Stores the edit on blur, and returns to the rendered view. Nothing is stored when the text did not change. */
async function onBlur() {
  entrySeq++
  if (!editing.value || committing) return
  committing = true
  entryList = null
  close()
  const snapshot = model.value
  if (snapshot.display !== baseline) commitStored(await storeFrom(snapshot))
  committing = false
  editing.value = false
  writeArea(rendered.value.display)
  if (document.activeElement === area.value) void beginEdit()
}

function close() {
  open.value = false
  pickRange = null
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

/** Entries for the stage-one picker. Fetched once per edit session, then kept until blur. */
let entryList: EntrySummary[] | null = null

async function entryItems(query: string): Promise<PickItem[]> {
  const q = query.trim().toLowerCase()
  entryList ??= await listEntrySummaries(null)
  const list = entryList
  return list
    .filter((s) => s.handle && (s.name.toLowerCase().includes(q) || s.handle.toLowerCase().includes(q)))
    .map(
      (s): PickItem => ({
        key: s.id,
        label: s.name,
        detail: literalOf(s.handle),
        text: literalOf(s.handle),
        ref: { entryId: s.id },
        next: { stage: 'keys', handle: s.handle, ref: { entryId: s.id } },
      }),
    )
}

/** The entry's own handle first, then its alias keys. Empty when the entry has no alias keys. */
async function keyItems(handle: string, query: string): Promise<PickItem[]> {
  const found = await resolveMention(`@${handle}`)
  if (found.status !== 'resolved') return []
  const aliases = await listDerivedAliases(found.entryId)
  if (aliases.length === 0) return []
  const q = query.toLowerCase()
  const keys = aliases.flatMap((a): PickItem[] => {
    const key = `${a.head}:${a.otherHandle}`
    if (!key.toLowerCase().startsWith(q)) return []
    return [
      {
        key,
        label: key,
        detail: a.values.map((v) => v.text).join('、'),
        text: `@${handle}:${key}:`,
        next: { stage: 'values', handle, key },
      },
    ]
  })
  const self: PickItem = {
    key: 'self',
    label: literalOf(handle),
    detail: label('主要', 'Primary'),
    text: literalOf(handle),
    ref: { entryId: found.entryId },
  }
  return [self, ...keys]
}

/** Every value of the key, each with its one-based position as the index. */
async function valueItems(handle: string, key: string, idxQuery: string): Promise<PickItem[]> {
  const found = await resolveMention(`@${handle}`)
  if (found.status !== 'resolved') return []
  const aliases = await listDerivedAliases(found.entryId)
  const alias = aliases.find((a) => `${a.head}:${a.otherHandle}`.toLowerCase() === key.toLowerCase())
  if (!alias) return []
  return alias.values.flatMap((v, i): PickItem[] => {
    const idx = i + 1
    if (!String(idx).startsWith(idxQuery)) return []
    return [
      {
        key: v.id,
        label: v.text,
        detail: String(idx),
        text: literalOf(handle, { head: alias.head, other: alias.otherHandle, idx }),
        ref: { entryId: found.entryId, aliasValueId: v.id },
      },
    ]
  })
}

function triggerItems(t: MentionTrigger): Promise<PickItem[]> {
  if (t.stage === 'entry') return entryItems(t.query)
  if (t.stage === 'key') return keyItems(t.handle, t.query)
  return valueItems(t.handle, t.key, t.idx)
}

/** Opens the picker with the items of a load. An empty load runs `onEmpty`, or closes the picker. */
async function showItems(load: () => Promise<PickItem[]>, onEmpty?: () => void) {
  const seq = ++requestSeq
  const found = await load()
  if (seq !== requestSeq) return
  if (found.length === 0) {
    if (onEmpty) onEmpty()
    else close()
    return
  }
  items.value = found
  active.value = 0
  open.value = true
  placePicker()
}

async function refreshPicker(value: string, caret: number) {
  const t = mentionTriggerAt(value, caret)
  if (!t) return close()
  pickRange = { start: t.start, end: t.end }
  await showItems(() => triggerItems(t))
}

/** Replaces the range with `text` and returns the caret after it. */
function replaceRange(range: TextRange, text: string): number {
  const before = model.value.display
  const display = before.slice(0, range.start) + text + before.slice(range.end)
  const caret = range.start + text.length
  model.value = applyEdit(model.value, display, caret)
  writeArea(model.value.display, caret)
  return caret
}

/** Makes the range a mention anchor on `ref`, and closes the picker. */
function finishRange(range: TextRange, text: string, ref: MentionRef) {
  close()
  model.value = insertMention(model.value, range, ref, text)
  writeArea(model.value.display, range.start + text.length)
}

/** Opens the next stage right after the chosen text. With no items, the entry itself becomes the anchor. */
async function openStage(next: Next, range: TextRange) {
  pickRange = range
  await showItems(
    () => (next.stage === 'keys' ? keyItems(next.handle, '') : valueItems(next.handle, next.key, '')),
    () => (next.stage === 'keys' ? finishRange(range, literalOf(next.handle), next.ref) : close()),
  )
}

function accept(item: PickItem) {
  const range = pickRange
  if (!range) return
  if (item.next) {
    close()
    const caret = replaceRange(range, item.text)
    void openStage(item.next, { start: range.start, end: caret })
    return
  }
  if (item.ref) finishRange(range, item.text, item.ref)
  else close()
}

/** Lists the entry's own name, then one option per value of each relation alias. */
async function openMenu(index: number) {
  const a = rendered.value.anchors[index]
  if (!a) return
  const seq = ++menuSeq
  const holder = a.ref.entryId
  const r: ResolvedMention | undefined = byKey.value[refKey(a.ref)]
  const name = r?.name || rendered.value.display.slice(a.start, a.start + a.length)
  const options: AnchorOption[] = [
    { key: refKey({ entryId: holder }), text: name, detail: label('主要', 'Primary'), ref: { entryId: holder } },
  ]
  try {
    for (const alias of await listDerivedAliases(holder)) {
      for (const v of alias.values) {
        const ref = { entryId: holder, aliasValueId: v.id }
        const detail = `${label('關係', 'Relation')}:${alias.otherHandle}`
        options.push({ key: refKey(ref), text: v.text, detail, ref })
      }
    }
  } catch (e) {
    useToastStore().pushError(e, labelNow('無法讀取別名', 'Could not load aliases'))
  }
  if (seq !== menuSeq) return
  menu.value = { index, title: label(`引用 ${name}`, `Mention ${name}`), current: refKey(a.ref), options }
  placePicker(260, 240)
  await nextTick()
  menuEl.value?.querySelector<HTMLInputElement>('input:checked')?.focus()
}

function onPressOutside(event: MouseEvent) {
  if (!wrap.value?.contains(event.target as Node)) closeMenu()
}

/** Points the token at the chosen reference. Its text shows at once, before the resolution arrives. */
function choose(option: AnchorOption) {
  const m = menu.value
  if (!m) return
  closeMenu()
  byKey.value = {
    ...byKey.value,
    [refKey(option.ref)]: {
      status: 'ok',
      displayText: option.text,
      handle: '',
      name: '',
      typeId: '',
      entryId: option.ref.entryId,
    },
  }
  commitStored(replaceToken(stored.value, m.index, option.ref))
}

function move(step: number) {
  const n = items.value.length
  if (n === 0) return
  active.value = (active.value + step + n) % n
}

function onKeydown(event: KeyboardEvent) {
  const action = pickerAction(event)
  if (!open.value || !action) return
  if (action === 'down') move(1)
  else if (action === 'up') move(-1)
  else if (action === 'confirm') {
    const item = items.value[active.value]
    if (item) accept(item)
  } else close()
  event.preventDefault()
}

/**
 * Outside composition, each input is applied at once. Browser undo arrives the same way, and an undo that
 * restores a dropped anchor's text leaves that text plain (known limit).
 */
function onInput(event: Event) {
  if (!editing.value) return
  const el = event.target as HTMLTextAreaElement
  if (composing || (event as InputEvent).isComposing) return close()
  const at = applyTyped(el.value, el.selectionStart)
  syncCaret()
  syncProse()
  grow()
  void refreshPicker(model.value.display, at)
}

function onCompositionStart() {
  composing = true
  close()
}

/** IME text is applied once, here. The value is not rewritten during composition. */
function onCompositionEnd() {
  composing = false
  const el = area.value
  if (!el || !editing.value) return
  const at = applyTyped(el.value, el.selectionStart)
  syncCaret()
  syncProse()
  void refreshPicker(model.value.display, at)
}

watch(menu, (value) => {
  if (value) document.addEventListener('mousedown', onPressOutside)
  else document.removeEventListener('mousedown', onPressOutside)
})
watch(
  () => props.modelValue,
  (value) => {
    if (value !== stored.value) stored.value = value
  },
)
watch(
  () => rendered.value.display,
  (text) => {
    if (!editing.value) writeArea(text)
  },
)
watch([rendered, model], () => nextTick(grow))
watch(editing, () => nextTick(grow))
onMounted(() => {
  writeArea(rendered.value.display)
  grow()
  document.addEventListener('selectionchange', syncCaret)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onPressOutside)
  document.removeEventListener('selectionchange', syncCaret)
  if (editing.value) void onBlur()
})
</script>

<template>
  <div
    ref="wrap"
    class="mt-field"
    :class="{ 'is-readonly': disabled, 'is-editing': editing, 'is-prose': variant === 'prose', 'is-dimming': dimming }"
  >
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
        <span v-else :class="{ 'is-dim': seg.dim }" :data-start="seg.start" :data-end="seg.end">{{ seg.text }}</span>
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
      :readonly="disabled || !editing"
      :aria-disabled="disabled ? 'true' : undefined"
      :aria-invalid="invalid ? 'true' : undefined"
      @input="onInput"
      @keydown="onKeydown"
      @scroll="syncScroll"
      @focus="onFocus"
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
        @mousedown.prevent="accept(item)"
      >
        <span>{{ item.label }}</span>
        <small>{{ item.detail }}</small>
      </li>
    </ul>
    <div
      v-if="menu"
      ref="menuEl"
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
          @click="opt.key === menu.current && closeMenu()"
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
.mt-field:not(.is-editing) .nl-input.nl-textarea { pointer-events: none; }
.mt-field:not(.is-editing) .mt-mirror { pointer-events: auto; overflow-y: auto; cursor: text; }
.mt-field.is-editing .mt-mirror { visibility: hidden; }
.mt-field.is-editing .nl-input.nl-textarea { color: var(--ink); }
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

/* Prose: a 1px frame outside the text box, so padding and width stay put. Bottom room keeps the empty area clickable. */
.mt-field.is-prose {
  min-height: 100%;
  border-radius: var(--radius-md);
  box-shadow: 0 0 0 1px var(--border-strong);
}
.mt-field.is-prose .nl-input.nl-textarea { box-shadow: none; }
.mt-field.is-prose .nl-input.nl-textarea,
.mt-field.is-prose .mt-mirror {
  min-height: 100%;
  max-height: none;
  padding: var(--space-4) var(--space-5) 48px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: var(--editor-font-size, 17px);
  line-height: var(--editor-line-height, 30px);
}
.mt-field.is-prose.is-readonly .mt-mirror { color: var(--ink-disabled); }

/* Focus dimming: the textarea text goes transparent, and the mirror beneath it shows the literal text. */
.mt-field.is-dimming .nl-input.nl-textarea { color: transparent; }
.mt-field.is-dimming .mt-mirror { visibility: visible; }
.mt-mirror .is-dim { color: var(--ink-muted); transition: color var(--dur-base) var(--ease-out); }
@media (prefers-reduced-motion: reduce) { .mt-mirror .is-dim { transition: none; } }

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
