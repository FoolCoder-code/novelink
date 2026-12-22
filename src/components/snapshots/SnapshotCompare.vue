<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronUp } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'
import { splitSegments, tokenBody } from '@/db/mentionToken'
import {
  collapseUnchanged,
  diffParagraphs,
  hunks,
  lineMark,
  type CharPart,
  type Hunk,
  type ParagraphRow,
  type PartKind,
  type RowKind,
} from '@/snapshots/diff'
import '@/components/mentionStyle.css'

const props = defineProps<{
  older: string
  newer: string
  olderLabel: string
  newerLabel: string
  /** Display name for a mention token body, such as `e:<entryId>`. */
  mentionLabel: (token: string) => string
}>()

interface Header {
  title: string
  counts: string
}
interface Entry {
  key: string
  row: ParagraphRow
  header?: Header
}
interface Block {
  fold?: number
  entries: Entry[]
}
interface Piece {
  tag: 'span' | 'del' | 'ins'
  token: boolean
  text: string
}
interface Cell {
  kind: 'void' | 'del' | 'add' | ''
  line: number
  mark: string
  word: string
  pieces: Piece[]
}

const label = useLabel()
const rows = computed(() => diffParagraphs(props.older, props.newer))
const hunkList = computed(() => hunks(rows.value))

/** Hunk ranges use the newer side's line numbers, or the older side's when nothing was added. */
function headerOf(hunk: Hunk): Header {
  const slice = rows.value.slice(hunk.start, hunk.end + 1)
  const side = slice.some((row) => row.newIndex !== null) ? 'newIndex' : 'oldIndex'
  const lines = slice.flatMap((row) => {
    const at = row[side]
    return at === null ? [] : [at + 1]
  })
  const from = Math.min(...lines)
  const to = Math.max(...lines)
  const counts = [
    hunk.modified && label(`修改 ${hunk.modified}`, `Modified ${hunk.modified}`),
    hunk.added && label(`新增 ${hunk.added}`, `Added ${hunk.added}`),
    hunk.removed && label(`刪除 ${hunk.removed}`, `Removed ${hunk.removed}`),
  ]
  return {
    title: label(`第 ${from}–${to} 行`, `Lines ${from}–${to}`),
    counts: counts.filter(Boolean).join(' · '),
  }
}

const headers = computed(() => new Map<ParagraphRow, Header>(hunkList.value.map((hunk) => [rows.value[hunk.start], headerOf(hunk)])))

const blocks = computed<Block[]>(() =>
  collapseUnchanged(rows.value).map((item) => {
    const list = item.type === 'row' ? [item.row] : item.rows
    const entries = list.map((row) => ({ key: `${row.oldIndex}-${row.newIndex}`, row, header: headers.value.get(row) }))
    return item.type === 'row' ? { entries } : { fold: item.count, entries }
  }),
)

const TAG: Record<PartKind, Piece['tag']> = { same: 'span', removed: 'del', added: 'ins' }

function pieces(runs: CharPart[]): Piece[] {
  return runs.flatMap(({ kind, text }) =>
    splitSegments(text).map((seg): Piece =>
      'token' in seg
        ? { tag: TAG[kind], token: true, text: props.mentionLabel(tokenBody(seg.token)) }
        : { tag: TAG[kind], token: false, text: seg.text },
    ),
  )
}

function markWord(kind: RowKind): string {
  if (kind === 'added') return label('新增', 'Added')
  if (kind === 'removed') return label('刪除', 'Removed')
  if (kind === 'modified') return label('修改', 'Modified')
  return ''
}

/** Old side shows what was removed or kept; new side shows what was added or kept. */
function cellOf(row: ParagraphRow, side: 'old' | 'new'): Cell {
  const index = side === 'old' ? row.oldIndex : row.newIndex
  if (index === null) return { kind: 'void', line: 0, mark: '', word: '', pieces: [] }
  const runs: CharPart[] =
    row.kind === 'modified'
      ? (row.parts ?? []).filter((part) => part.kind !== (side === 'old' ? 'added' : 'removed'))
      : [{ kind: 'same', text: (side === 'old' ? row.old : row.new) ?? '' }]
  return {
    kind: row.kind === 'removed' ? 'del' : row.kind === 'added' ? 'add' : '',
    line: index + 1,
    mark: lineMark(row),
    word: markWord(row.kind),
    pieces: pieces(runs),
  }
}

const region = ref<HTMLElement | null>(null)
const cursor = ref(-1)

function go(step: 1 | -1) {
  const headers = Array.from(region.value?.querySelectorAll<HTMLElement>('.snap-hunk') ?? [])
  if (!headers.length) return
  cursor.value = Math.min(Math.max(cursor.value + step, 0), headers.length - 1)
  headers[cursor.value].scrollIntoView({ block: 'start' })
}
</script>

<template>
  <section class="snap-compare">
    <div class="snap-compare__bar">
      <button
        type="button"
        class="snap-icon"
        :disabled="!hunkList.length"
        :aria-label="label('上一處變更', 'Previous change')"
        @click="go(-1)"
      >
        <ChevronUp aria-hidden="true" />
      </button>
      <button
        type="button"
        class="snap-icon"
        :disabled="!hunkList.length"
        :aria-label="label('下一處變更', 'Next change')"
        @click="go(1)"
      >
        <ChevronDown aria-hidden="true" />
      </button>
    </div>

    <div ref="region" class="snap-diff" role="region" tabindex="0" :aria-label="label('版本內容', 'Version text')">
      <div class="snap-diff__head">
        <p>{{ label('舊', 'Older') }} {{ olderLabel }}</p>
        <p>{{ label('新', 'Newer') }} {{ newerLabel }}</p>
      </div>

      <component
        :is="block.fold === undefined ? 'div' : 'details'"
        v-for="(block, b) in blocks"
        :key="b"
        :class="block.fold === undefined ? undefined : 'snap-fold'"
      >
        <summary v-if="block.fold !== undefined">{{ label(`${block.fold} 行未變更`, `${block.fold} unchanged lines`) }}</summary>
        <template v-for="entry in block.entries" :key="entry.key">
          <p v-if="entry.header" class="snap-hunk">
            <span>{{ entry.header.title }}</span>
            <span>{{ entry.header.counts }}</span>
          </p>
          <div class="snap-row">
            <div
              v-for="(side, c) in (['old', 'new'] as const)"
              :key="side"
              class="snap-cell"
              :class="[c === 1 && 'snap-cell--new', cellOf(entry.row, side).kind && `snap-cell--${cellOf(entry.row, side).kind}`]"
            >
              <template v-if="cellOf(entry.row, side).kind !== 'void'">
                <span class="snap-ln">{{ cellOf(entry.row, side).line }}</span>
                <span class="snap-mk">
                  <template v-if="cellOf(entry.row, side).mark">
                    <span aria-hidden="true">{{ cellOf(entry.row, side).mark }}</span>
                    <span class="snap-sr">{{ cellOf(entry.row, side).word }}</span>
                  </template>
                </span>
                <p class="snap-tx">
                  <component
                    :is="piece.tag"
                    v-for="(piece, i) in cellOf(entry.row, side).pieces"
                    :key="i"
                    :class="{ 'mt-token': piece.token }"
                  >{{ piece.text }}</component>
                </p>
              </template>
            </div>
          </div>
        </template>
      </component>
    </div>
  </section>
</template>

<style scoped>
.snap-compare { display: grid; grid-template-rows: auto minmax(0, 1fr); min-width: 0; min-height: 0; }
.snap-compare__bar { display: flex; justify-content: flex-end; gap: var(--space-2); padding: var(--space-2) var(--space-4); border-bottom: 1px solid var(--border); }
.snap-icon {
  display: grid;
  place-items: center;
  width: var(--control-sm);
  height: var(--control-sm);
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  color: var(--ink);
  cursor: pointer;
}
.snap-icon:hover:not(:disabled) { background: var(--surface-0); }
.snap-icon:disabled { color: var(--ink-disabled); cursor: not-allowed; }
.snap-icon svg { width: 14px; height: 14px; }
.snap-icon:focus-visible, .snap-diff:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

.snap-diff { min-width: 0; min-height: 0; overflow: auto; }
@media (prefers-reduced-motion: no-preference) {
  .snap-diff { scroll-behavior: smooth; }
}
.snap-diff__head { position: sticky; top: 0; z-index: 1; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); background: color-mix(in srgb, var(--surface-2) 92%, transparent); border-bottom: 1px solid var(--border); }
.snap-diff__head p { margin: 0; padding: var(--space-2) var(--space-4); font-size: 12px; line-height: 16px; font-weight: 500; color: var(--ink-muted); }
.snap-diff__head p + p { border-left: 1px solid var(--border); }
.snap-hunk { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-4); margin: 0; padding: var(--space-1) var(--space-4); background: var(--surface-1); border-bottom: 1px solid var(--border); font-size: 12px; line-height: 16px; color: var(--ink-muted); scroll-margin-top: var(--control-md); }
.snap-hunk span:first-child { color: var(--ink); font-weight: 500; }
.snap-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.snap-cell { display: grid; grid-template-columns: 40px 20px minmax(0, 1fr); align-items: start; min-width: 0; }
.snap-cell--new { border-left: 1px solid var(--border); }
.snap-cell--void { background: var(--surface-0); }
.snap-ln { padding: 4px var(--space-2) 4px 0; text-align: right; font-family: var(--font-mono); font-size: 11px; line-height: 16px; color: var(--ink-muted); font-variant-numeric: tabular-nums; user-select: none; }
.snap-mk { padding: 4px 0; text-align: center; font-family: var(--font-mono); font-size: 11px; line-height: 16px; color: var(--ink); }
.snap-tx { margin: 0; padding: 2px var(--space-4) 2px var(--space-2); font-family: var(--font-serif); font-size: 16px; line-height: 24px; }
.snap-sr { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.snap-cell--del { background: color-mix(in srgb, var(--danger) 10%, var(--surface-2)); }
.snap-cell--del .snap-tx { color: var(--ink-muted); text-decoration: line-through; text-decoration-thickness: 1.5px; }
.snap-cell--add { background: color-mix(in srgb, var(--success) 12%, var(--surface-2)); }
.snap-cell--add .snap-tx { text-decoration: underline; text-decoration-color: var(--success); text-decoration-thickness: 1.5px; text-underline-offset: 4px; }
.snap-tx del { color: var(--ink-muted); text-decoration: line-through; text-decoration-thickness: 1.5px; background: color-mix(in srgb, var(--danger) 10%, transparent); }
.snap-tx ins { color: var(--ink); text-decoration: underline; text-decoration-color: var(--success); text-decoration-thickness: 1.5px; text-underline-offset: 4px; background: color-mix(in srgb, var(--success) 12%, transparent); }
.snap-fold { border-bottom: 1px solid var(--border); }
.snap-fold > summary { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-4); font-size: 12px; line-height: 16px; color: var(--ink-muted); cursor: pointer; list-style: none; }
.snap-fold > summary::-webkit-details-marker { display: none; }
.snap-fold > summary::before { content: "▸"; }
.snap-fold[open] > summary::before { content: "▾"; }
.snap-fold > summary:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
</style>
