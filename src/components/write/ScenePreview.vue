<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { getManuscriptTree } from '@/api/manuscript'
import '@/components/mentionStyle.css'
import { useBrokenLiterals, useMentionResolution } from '@/components/useMentionResolution'
import { useLabel } from '@/i18n/label'
import { fromStored, refKey, type AnchoredText, type Placeholders } from '@/mention/anchors'
import { mentionOptions, type MentionOption } from '@/mention/options'
import { spansOf } from '@/mention/spans'
import { useSettingsStore } from '@/stores/settings'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useToastStore } from '@/stores/toast'
import { decodeBody } from '@/utils/manuscriptText'

interface Segment {
  text: string
  /** Index into the anchors of the text. Null for plain text. */
  anchor: number | null
  /** A broken mention or a broken literal. */
  missing: boolean
  /** An empty field, shown by its name. */
  empty?: boolean
}

interface OpenMention {
  title: string
  options: (MentionOption & { current: boolean })[]
}

/** Shows the stored text of the scene, or `text` when given, such as that of a snapshot. */
const props = defineProps<{ sceneId: string; title?: string; text?: string }>()
const emit = defineEmits<{ loaded: [] }>()

const label = useLabel()
const { minimal } = useInterfaceLevel()
const toast = useToastStore()
const settings = useSettingsStore()
/** Stored text: the body with mention tokens, as the editor keeps it. */
const stored = ref('')
const byKey = useMentionResolution(stored)
const broken = useBrokenLiterals(stored)
const placeholders = computed<Placeholders>(() => ({
  pending: label('〔解析中〕', '〔Resolving〕'),
  entryMissing: label('〔已刪除條目〕', '〔Entry removed〕'),
  aliasMissing: label('〔已刪除別名〕', '〔Alias removed〕'),
  relationMissing: label('〔已刪除關係〕', '〔Relation removed〕'),
  slotMissing: label('〔已刪除欄位〕', '〔Field removed〕'),
}))
const model = computed<AnchoredText>(() => fromStored(stored.value, byKey.value, placeholders.value))

/** One list of segments per line. Each line of the stored text is one paragraph. */
const paragraphs = computed<Segment[][]>(() => splitLines(model.value, broken.value))

const opened = ref<OpenMention | null>(null)
const openedIndex = ref<number | null>(null)
const cardEl = ref<HTMLElement | null>(null)
let openSeq = 0
let loadSeq = 0

function splitLines(text: AnchoredText, broken: ReadonlySet<string>): Segment[][] {
  if (text.display === '') return []
  const lines: Segment[][] = [[]]
  let index = -1
  for (const span of spansOf(text.display, text.anchors, broken)) {
    if (span.anchor) index++
    span.text.split('\n').forEach((piece, i) => {
      if (i > 0) lines.push([])
      if (piece !== '') {
        lines[lines.length - 1]!.push({ text: piece, anchor: span.anchor ? index : null, missing: span.missing, empty: span.empty })
      }
    })
  }
  return lines
}

/** A mention opens only when it resolved to an entry. Broken and pending mentions, and slot links, have nothing to open. */
function isOpenable(index: number): boolean {
  const anchor = model.value.anchors[index]
  return !!anchor && !anchor.missing && anchor.ref.slotId === undefined && byKey.value[refKey(anchor.ref)] !== undefined
}

/** Read-only card: the entry and its relation aliases, with the one this mention uses marked. Nothing is changed. */
async function openMention(index: number) {
  const anchor = model.value.anchors[index]
  if (!anchor) return
  const seq = ++openSeq
  const name = byKey.value[refKey(anchor.ref)]?.name || model.value.display.slice(anchor.start, anchor.start + anchor.length)
  const current = refKey(anchor.ref)
  const options = await mentionOptions(anchor.ref, name, !minimal.value, (error) => toast.pushError(error, label('無法讀取別名', 'Could not load aliases')))
  if (seq !== openSeq) return
  opened.value = { title: label(`引用 ${name}`, `Mention ${name}`), options: options.map((o) => ({ ...o, current: o.key === current })) }
  openedIndex.value = index
  await nextTick()
  cardEl.value?.querySelector<HTMLButtonElement>('button')?.focus()
}

function close() {
  openSeq++
  opened.value = null
  openedIndex.value = null
}

async function load(id: string) {
  const seq = ++loadSeq
  close()
  if (props.text !== undefined) {
    stored.value = props.text
    return
  }
  stored.value = ''
  try {
    const tree = await getManuscriptTree()
    if (seq !== loadSeq) return
    const node = tree.find((candidate) => candidate.id === id)
    const body = decodeBody(node?.bodyJson ?? null)
    if (body === null) {
      toast.push(label('無法讀取此場景的內容。', 'Could not read this scene.'))
      return
    }
    stored.value = body
    emit('loaded')
  } catch (error) {
    if (seq === loadSeq) toast.pushError(error)
  }
}

watch(
  () => [props.sceneId, props.text] as const,
  ([id]) => load(id),
)

onMounted(() => load(props.sceneId))
</script>

<template>
  <article class="nl-preview" :style="{ maxWidth: `${settings.editorWidth}px` }">
    <h1 v-if="title" class="nl-preview__title">{{ title }}</h1>
    <section v-if="opened" ref="cardEl" class="nl-preview__card" role="dialog" :aria-label="opened.title" @keydown.esc="close">
      <header class="nl-preview__card-head">
        <p class="nl-preview__card-title">{{ opened.title }}</p>
        <button type="button" class="nl-preview__close" :aria-label="label('關閉', 'Close')" @click="close">×</button>
      </header>
      <ul class="nl-preview__options">
        <li v-for="option in opened.options" :key="option.key" :aria-current="option.current ? 'true' : undefined">
          <span>{{ option.text }}</span>
          <small>{{ option.detail }}</small>
        </li>
      </ul>
    </section>
    <div class="nl-preview__text">
      <p v-for="(line, lineIndex) in paragraphs" :key="lineIndex" class="nl-preview__line">
        <template v-for="(segment, segmentIndex) in line" :key="segmentIndex">
          <button
            v-if="segment.anchor !== null && isOpenable(segment.anchor)"
            type="button"
            class="mt-token nl-preview__mention"
            :aria-expanded="openedIndex === segment.anchor ? 'true' : 'false'"
            @click="openMention(segment.anchor)"
          >{{ segment.text }}</button>
          <span
            v-else-if="segment.missing || segment.anchor !== null"
            class="mt-token"
            :class="{ 'is-missing': segment.missing, 'is-empty': segment.empty }"
          >{{ segment.text }}</span>
          <template v-else>{{ segment.text }}</template>
        </template>
        <br v-if="line.length === 0" />
      </p>
    </div>

  </article>
</template>

<style scoped>
.nl-preview {
  box-sizing: border-box;
  width: 100%;
  min-height: 100%;
  margin: 0 auto;
  font-family: var(--font-serif);
  color: var(--ink);
}

.nl-preview__title {
  margin: 0 0 24px;
  font-size: 28px;
  line-height: 38px;
  font-weight: 600;
}

.nl-preview__text {
  padding-bottom: 48px;
  font-size: var(--editor-font-size, 17px);
  line-height: var(--editor-line-height, 30px);
  user-select: text;
}

.nl-preview__line {
  min-height: 30px;
  margin: 0;
  text-indent: var(--editor-indent, 0px);
}

.nl-preview__mention {
  margin: 0;
  padding: 0;
  border: 0;
  font: inherit;
  cursor: pointer;
}

.nl-preview__mention:focus-visible,
.nl-preview__close:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-preview__card {
  max-width: 320px;
  margin: 0 0 24px auto;
  padding: 8px 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-0);
  font-family: var(--font-sans);
  font-size: 13px;
}

.nl-preview__card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 8px 0 12px;
}

.nl-preview__card-title {
  margin: 4px 0;
  font-weight: 600;
}

.nl-preview__close {
  min-width: 24px;
  min-height: 24px;
  border: 0;
  background: transparent;
  color: var(--ink-muted);
  font-size: 16px;
  cursor: pointer;
}

.nl-preview__options {
  margin: 0;
  padding: 0;
  list-style: none;
}

.nl-preview__options li {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 4px 12px;
}

.nl-preview__options li[aria-current='true'] {
  color: var(--ink);
  font-weight: 600;
}

.nl-preview__options small {
  margin-left: auto;
  color: var(--ink-muted);
  font-size: 12px;
}
</style>
