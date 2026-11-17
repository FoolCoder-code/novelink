<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { convertLiteralMentions, resolveMentionIds } from '@/api/mention'
import { listDerivedAliases, type DerivedAlias } from '@/api/timeline'
import './mentionStyle.css'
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
  stripStray,
  toStored,
  type AnchoredText,
  type Edit,
  type MentionRef,
  type Placeholders,
  type ResolvedMention,
} from '@/mention/anchors'
import { editModelOf, gapsOf, literalFor, storedOf, unanchorBeforeColon, type Literal } from '@/mention/literal'
import { useToastStore } from '@/stores/toast'
import { dimSpans, mirrorTail, spansOf, type Span } from '@/mention/spans'
import { pickerAction } from '@/mention/pickerKeys'
import MentionPicker from './MentionPicker.vue'
import { useMentionPicker, type TextRange } from './useMentionPicker'
import { useBrokenLiterals, useMentionResolution } from './useMentionResolution'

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
/** Text that may hold a literal: a legacy `@`, or a braced opener. Only these runs go to the backend on blur. */
const LITERAL_START = /@|[{｛]{2}/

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
const broken = useBrokenLiterals(stored)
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

const spans = computed<Span[]>(() =>
  dimming.value
    ? dimSpans(model.value.display, caret.value)
    : spansOf(rendered.value.display, rendered.value.anchors, broken.value),
)
const mirrorText = computed(() => mirrorTail(dimming.value ? model.value.display : rendered.value.display))

const listId = computed(() => `${props.inputId}-mentions`)
const optionId = (i: number) => `${props.inputId}-mention-${i}`
const menu = ref<AnchorMenu | null>(null)
const picker = useMentionPicker({ field: wrap, replaceRange, anchorRange })
const { open, items, active, pickerStyle, close, placePicker, refresh, accept, openBraces } = picker
const activeId = computed(() => (open.value ? optionId(active.value) : undefined))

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
  return editModelOf(source, rendered.value.anchors, await literalsFor(mentionRefs(source)), at)
}

async function literalsFor(refs: MentionRef[]): Promise<Map<string, Literal>> {
  const out = new Map<string, Literal>()
  if (refs.length === 0) return out
  const results = await resolveMentionIds(refs)
  const holders = [...new Set(refs.flatMap((r) => (r.aliasValueId ? [r.entryId] : [])))]
  const aliases = new Map<string, DerivedAlias[]>()
  for (const id of holders) aliases.set(id, await listDerivedAliases(id))
  refs.forEach((ref, i) =>
    out.set(refKey(ref), literalFor(ref, results[i], aliases.get(ref.entryId) ?? [], placeholders.value)),
  )
  return out
}

/** Stored text for the edited literal. Each run converts on its own, and anchors keep their tokens. */
async function storeFrom(snapshot: AnchoredText): Promise<string> {
  const edited = unanchorBeforeColon(snapshot)
  const runs = gapsOf(edited).map((run) => stripStray(run))
  try {
    const converted = runs.some((run) => LITERAL_START.test(run)) ? await convertLiteralMentions(runs) : runs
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
  picker.endSession()
  const snapshot = model.value
  if (snapshot.display !== baseline) commitStored(await storeFrom(snapshot))
  committing = false
  editing.value = false
  writeArea(rendered.value.display)
  if (document.activeElement === area.value) void beginEdit()
}

function closeMenu() {
  menu.value = null
  menuSeq++
}

/** Replaces the range with `text` and puts the caret at `at` in it. Returns the caret. */
function replaceRange(range: TextRange, text: string, at = text.length): number {
  const before = model.value.display
  const display = before.slice(0, range.start) + text + before.slice(range.end)
  const caret = range.start + at
  model.value = applyEdit(model.value, display, caret)
  writeArea(model.value.display, caret)
  return caret
}

/** Makes the range a mention anchor on `ref`. */
function anchorRange(range: TextRange, text: string, ref: MentionRef) {
  model.value = insertMention(model.value, range, ref, text)
  writeArea(model.value.display, range.start + text.length)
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

/** Ctrl+J inserts a braced mention at the caret, also while the picker is closed. Other keys go to the picker. */
function onKeydown(event: KeyboardEvent) {
  if (pickerAction(event) === 'insert' && editing.value && area.value) {
    event.preventDefault()
    openBraces({ start: area.value.selectionStart, end: area.value.selectionEnd })
    return
  }
  picker.onKeydown(event)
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
  void refresh(model.value.display, at)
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
  void refresh(model.value.display, at)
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
          v-if="seg.anchor || seg.missing"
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
      class="mt-area"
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
    <MentionPicker
      v-if="open"
      :list-id="listId"
      :option-id="optionId"
      :items="items"
      :active="active"
      :label="label('提及條目', 'Mention entries')"
      :placement="pickerStyle"
      @pick="accept"
    />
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
.mt-field:not(.is-editing) .mt-area { pointer-events: none; }
.mt-field:not(.is-editing) .mt-mirror { pointer-events: auto; overflow-y: auto; cursor: text; }
.mt-field.is-editing .mt-mirror { visibility: hidden; }
.mt-field.is-editing .mt-area { color: var(--cat-ink); }
.mt-area {
  box-sizing: border-box;
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  font: 400 var(--cat-text-md) / 1.5 var(--cat-font-sans);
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
  caret-color: var(--cat-ink);
}
.mt-area[readonly] { background: transparent; }
.mt-area:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 1px; }
.mt-area[aria-invalid='true'] { border-color: var(--cat-danger); border-style: dashed; }

/* Prose: a 1px frame outside the text box, so padding and width stay put. Bottom room keeps the empty area clickable. */
.mt-field.is-prose {
  min-height: 100%;
  border-radius: var(--cat-radius);
  box-shadow: 0 0 0 1px var(--cat-line);
}
.mt-field.is-prose .mt-area { box-shadow: none; }
.mt-field.is-prose .mt-area,
.mt-field.is-prose .mt-mirror {
  min-height: 100%;
  max-height: none;
  padding: var(--cat-space-4) var(--cat-space-5) 48px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--cat-ink);
  font-family: var(--cat-font-serif);
  font-size: var(--editor-font-size, 17px);
  line-height: var(--editor-line-height, 30px);
}
.mt-field.is-prose.is-readonly .mt-mirror { color: var(--cat-sub); }

/* Focus dimming: the textarea text goes transparent, and the mirror beneath it shows the literal text. */
.mt-field.is-dimming .mt-area { color: transparent; }
.mt-field.is-dimming .mt-mirror { visibility: visible; }
.mt-mirror .is-dim { color: var(--cat-sub); transition: color var(--dur-base) var(--ease-out); }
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
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
  font-family: var(--cat-font-sans);
  font-size: 14px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  pointer-events: none;
}
.mt-field.is-readonly .mt-mirror { background: var(--cat-bg); color: var(--cat-sub); }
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
  background: var(--cat-panel);
  border: 1px solid var(--cat-line);
  border-radius: var(--cat-radius);
}
.mt-menu { width: 260px; }
.mt-menu__title { margin: 4px 8px; color: var(--cat-ink); font-size: 13px; font-weight: 600; }
.mt-menu__note { margin: 4px 8px; color: var(--cat-sub); font-size: 12px; }
.mt-radio {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: var(--cat-radius);
  color: var(--cat-ink);
  font-size: 13px;
  cursor: pointer;
}
.mt-radio.is-checked { background: var(--cat-sel); color: var(--cat-sel-ink); }
.mt-radio small { margin-left: auto; color: var(--cat-sub); font-size: 12px; }
.mt-radio input:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 1px; }
</style>
