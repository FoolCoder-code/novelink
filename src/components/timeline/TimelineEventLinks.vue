<script setup lang="ts">
import { nameFinder } from '@/utils/names'
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { X } from 'lucide-vue-next'
import type { EffectiveEvent, EventDate, EventLink, EventSide } from '@/api/timeline'
import { useLabel } from '@/i18n/label'
import ItemRow from '@/components/ItemRow.vue'
import { useEventLinksStore } from '@/stores/eventLinks'
import { useLanguageStore } from '@/stores/language'
import { formatDate } from '@/timeline/date'
import { useFixedList } from '@/components/db/entry/useFixedList'

/** Links of the selected event. Adding needs a scheduled own event, and group events cannot be linked in a project. */
const props = defineProps<{
  event: EffectiveEvent
  events: EffectiveEvent[]
  links: EventLink[]
}>()
/** `open` asks the page to select a linked event and bring it into view. */
const emit = defineEmits<{ open: [entryId: string] }>()

const label = useLabel()
const language = useLanguageStore()
const store = useEventLinksStore()
const uid = useId()

const id = computed(() => props.event.event.id)
const query = ref('')
const picked = ref<string | null>(null)
/** The four ways two events can be linked, named from this event's side. */
const PAIRS = [
  ['start', 'start'],
  ['start', 'end'],
  ['end', 'start'],
  ['end', 'end'],
] as const satisfies readonly (readonly [EventSide, EventSide])[]
const pair = ref(0)
const listOpen = ref(false)
/** The option the keyboard is on. */
const at = ref(0)
const inputEl = ref<HTMLElement | null>(null)
const listEl = ref<HTMLElement | null>(null)

const inherited = computed(() => props.event.source !== 'own')
const unscheduled = computed(() => props.event.event.start === null)
const blocked = computed(() => inherited.value || unscheduled.value)
const reason = computed(() => {
  if (inherited.value) return label('群組事件不能連結', 'Group events cannot be linked')
  if (unscheduled.value) return label('請先設定開始日期', 'Set a start date first')
  return undefined
})

const SIDE_WORDS = { start: ['開始', 'start'], end: ['結束', 'end'] } as const
/** Both sides named, since a link has no direction: "this start · their end". */
const shortSides = (mine: EventSide, theirs: EventSide) =>
  label(`本事件${SIDE_WORDS[mine][0]} · 對方${SIDE_WORDS[theirs][0]}`, `this ${SIDE_WORDS[mine][1]} · their ${SIDE_WORDS[theirs][1]}`)
/** Where a side sits on a pair's picture: the bar's left end for the start, its right end for the end, as on the timeline. */
const GLYPH_X = { start: 9, end: 39 } as const
/** The link joins the middle of each bar's side and leaves it outward, as on the timeline. */
const glyphPath = (mine: EventSide, theirs: EventSide) => {
  const out = (side: EventSide) => GLYPH_X[side] + (side === 'start' ? -8 : 8)
  return `M${GLYPH_X[mine]} 9 C${out(mine)} 9 ${out(theirs)} 27 ${GLYPH_X[theirs]} 27`
}
const pairLines = (mine: EventSide, theirs: EventSide) =>
  [label(`本事件${SIDE_WORDS[mine][0]}`, `this ${SIDE_WORDS[mine][1]}`), label(`對方${SIDE_WORDS[theirs][0]}`, `their ${SIDE_WORDS[theirs][1]}`)] as const
/** One phrase per row: "this event's start · the other's end". */
const sidesText = (mine: EventSide, theirs: EventSide) =>
  label(`本事件的${SIDE_WORDS[mine][0]} · 對方的${SIDE_WORDS[theirs][0]}`, `this event's ${SIDE_WORDS[mine][1]} · the other's ${SIDE_WORDS[theirs][1]}`)

function titleOf(entryId: string): string {
  return props.events.find((e) => e.event.id === entryId)?.event.title ?? entryId
}

/** The links of this event, seen from its side. */
const rows = computed(() =>
  props.links
    .filter((link) => link.aEntryId === id.value || link.bEntryId === id.value)
    .map((link) =>
      link.aEntryId === id.value
        ? { id: link.id, other: link.bEntryId, name: titleOf(link.bEntryId), mine: link.aSide, theirs: link.bSide }
        : { id: link.id, other: link.aEntryId, name: titleOf(link.aEntryId), mine: link.bSide, theirs: link.aSide },
    ),
)

// shortcut: nearness ignores calendar differences (30-day months, 12 per year); good enough to rank candidates.
const dayKey = (d: EventDate) => d.year * 372 + ((d.month ?? 1) - 1) * 31 + (d.day ?? 1)

/** The own, scheduled events nearest in time to this one, matched by name. */
const candidates = computed(() => {
  const found = nameFinder(query.value)
  const here = props.event.event.start === null ? 0 : dayKey(props.event.event.start)
  const away = (e: EffectiveEvent) => Math.abs(dayKey(e.event.start!) - here)
  return props.events
    .filter((e) => e.event.id !== id.value && e.source === 'own' && e.event.start !== null)
    .filter((e) => found(e.event.title))
    .sort((a, b) => away(a) - away(b))
    .slice(0, 8)
})
const listShown = computed(() => listOpen.value && candidates.value.length > 0)
const { place } = useFixedList(inputEl, listEl, listShown)
watch(candidates, place, { flush: 'post' })

/** The pair under the pointer or keyboard focus: the timeline previews it before it is picked. */
const pairAt = ref<number | null>(null)
/**
 * The link the timeline draws as a ghost: to the picked event, or to the one the list is on, with the pair being
 * pointed at or the chosen one.
 */
watch(
  () => {
    const other = picked.value ?? (listShown.value ? (candidates.value[at.value]?.event.id ?? null) : null)
    if (other === null || blocked.value) return null
    const [mine, theirs] = PAIRS[pairAt.value ?? pair.value]!
    return { aEntryId: id.value, aSide: mine, bEntryId: other, bSide: theirs }
  },
  (ghost) => (store.preview = ghost),
  { immediate: true, deep: true },
)
onBeforeUnmount(() => (store.preview = null))

function onQuery(event: Event) {
  query.value = (event.target as HTMLInputElement).value
  picked.value = null
  at.value = 0
  listOpen.value = true
}

function choose(item: EffectiveEvent) {
  picked.value = item.event.id
  query.value = item.event.title
  listOpen.value = false
}

function onKey(event: KeyboardEvent) {
  const last = candidates.value.length - 1
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!listOpen.value) return void (listOpen.value = true)
    at.value = event.key === 'ArrowDown' ? Math.min(last, at.value + 1) : Math.max(0, at.value - 1)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const item = candidates.value[at.value]
    if (listShown.value && item) choose(item)
  } else if (event.key === 'Escape' && listShown.value) {
    // Only the list closes, not the form.
    event.preventDefault()
    event.stopPropagation()
    listOpen.value = false
  }
}

async function add() {
  if (picked.value === null || blocked.value) return
  const [mine, theirs] = PAIRS[pair.value]!
  if (await store.create(id.value, mine, picked.value, theirs)) {
    picked.value = null
    query.value = ''
  }
}
</script>

<template>
  <section class="tel" :aria-label="label('連結', 'Links')">
    <h3 class="tel__title">{{ label('連結', 'Links') }}</h3>
    <p v-if="rows.length === 0" class="tel__empty">{{ label('尚無連結', 'No links yet') }}</p>
    <ul v-else class="tel__list">
      <li v-for="row in rows" :key="row.id">
        <ItemRow
          class="tel__row"
          role="button"
          :name="row.name"
          :end="shortSides(row.mine, row.theirs)"
          :tip="sidesText(row.mine, row.theirs)"
          :aria-label="label(`前往 ${row.name}，${sidesText(row.mine, row.theirs)}`, `Go to ${row.name}, ${sidesText(row.mine, row.theirs)}`)"
          @click="emit('open', row.other)"
          @keydown.enter.self.prevent="emit('open', row.other)"
        >
          <template #trailing>
            <button
              type="button"
              class="nl-btn nl-btn--xs nl-btn--ghost"
              :disabled="inherited"
              :aria-label="label(`移除與 ${row.name} 的連結`, `Remove link to ${row.name}`)"
              @click.stop="store.remove(row.id)"
              @keydown.enter.stop
            ><X :size="14" aria-hidden="true" /></button>
          </template>
        </ItemRow>
      </li>
    </ul>

    <div
      class="tel__add"
      :class="{ 'nl-locked': inherited }"
      :aria-disabled="inherited ? 'true' : undefined"
      :inert="inherited"
      :title="reason"
    >
      <label class="tel__label" :for="`${uid}-search`">{{ label('對象事件', 'Event to link') }}</label>
      <!-- One event picked from a list filtered by its name, the nearest in time first. -->
      <input
        :id="`${uid}-search`"
        ref="inputEl"
        class="nl-input"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        autocomplete="off"
        :value="query"
        :placeholder="label('搜尋事件名稱', 'Search event names')"
        :aria-expanded="listShown"
        :aria-controls="`${uid}-list`"
        :aria-activedescendant="listShown ? `${uid}-option-${at}` : undefined"
        :disabled="blocked"
        @input="onQuery"
        @focus="listOpen = true"
        @click="listOpen = true"
        @blur="listOpen = false"
        @keydown="onKey"
      />
      <ul
        v-if="listShown"
        :id="`${uid}-list`"
        ref="listEl"
        class="tel__pop"
        role="listbox"
        :aria-label="label('可連結的事件', 'Events to link')"
        @mousedown.prevent
      >
        <li
          v-for="(c, i) in candidates"
          :id="`${uid}-option-${i}`"
          :key="c.event.id"
          role="option"
          class="tel__option"
          :class="{ 'tel__option--at': i === at }"
          :aria-selected="picked === c.event.id"
          @mousemove="at = i"
          @click="choose(c)"
        >
          <span class="tel__option-name">{{ c.event.title }}</span>
          <span class="tel__option-date">{{ formatDate(c.event.start!, c.event.precision) }}</span>
        </li>
      </ul>

      <span class="tel__label" :id="`${uid}-pair`">{{ label('連結的端點', 'Sides to link') }}</span>
      <div class="tel__pairs" :class="{ 'tel__pairs--one': language.secondary !== 'off' }" role="radiogroup" :aria-labelledby="`${uid}-pair`">
        <button
          v-for="(p, i) in PAIRS"
          :key="i"
          type="button"
          role="radio"
          class="tel__pair"
          :aria-checked="pair === i"
          :aria-label="shortSides(p[0], p[1])"
          :disabled="blocked"
          @click="pair = i"
          @pointerenter="pairAt = i"
          @pointerleave="pairAt = null"
          @focus="pairAt = i"
          @blur="pairAt = null"
        >
          <!-- This event on top, the other below, the link between the chosen ends. -->
          <svg class="tel__glyph" viewBox="0 0 48 36" width="48" height="36" aria-hidden="true" focusable="false">
            <rect class="tel__glyph-mine" x="9" y="6" width="30" height="6" rx="2" />
            <rect class="tel__glyph-theirs" x="9.5" y="24.5" width="29" height="5" rx="2" />
            <path class="tel__glyph-link" :d="glyphPath(p[0], p[1])" />
            <circle class="tel__glyph-dot" :cx="GLYPH_X[p[0]]" cy="9" r="2.5" />
            <circle class="tel__glyph-dot" :cx="GLYPH_X[p[1]]" cy="27" r="2.5" />
          </svg>
          <span class="tel__pair-text" aria-hidden="true">
            <span v-for="line in pairLines(p[0], p[1])" :key="line">{{ line }}</span>
          </span>
        </button>
      </div>

      <button
        type="button"
        class="nl-btn nl-btn--sm nl-btn--secondary"
        :disabled="blocked || picked === null"
        @click="add"
      >{{ label('新增連結', 'Add link') }}</button>
    </div>
  </section>
</template>

<style scoped>
.tel { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); min-width: 0; }
.tel__title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
.tel__empty { margin: 0; font-size: 12px; color: var(--ink-muted); }
.tel__list { display: grid; gap: var(--space-1); max-height: 40vh; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
/* Linked events above, the search to add more below, each scrolling on its own. */
.tel__add { display: grid; gap: var(--space-2); padding-top: var(--space-3); border-top: 1px solid var(--border); }
.tel__label { color: var(--ink); font-size: 13px; font-weight: 600; }
.tel__row { cursor: pointer; }
.tel__row:hover { background: var(--surface-0); }
.tel__pop { z-index: 30; box-sizing: border-box; max-height: 276px; margin: 0; padding: 4px; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-3); box-shadow: var(--shadow-popover); list-style: none; }
.tel__option { display: flex; align-items: center; gap: var(--space-2); height: 32px; padding: 0 8px; border-radius: var(--radius-sm); color: var(--ink); font-size: 13px; cursor: pointer; }
.tel__option--at { background: var(--surface-0); }
.tel__option[aria-selected='true'] { background: var(--accent-tint); color: var(--accent-text); }
.tel__option-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tel__option-date { flex: none; font-family: var(--font-mono); font-size: 11px; font-variant-numeric: tabular-nums; }
/* The four side pairs, two by two, each drawn and named, its two words level with the two bars. */
.tel__pairs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-1); }
/* Two languages make each name too long for two columns. */
.tel__pairs--one { grid-template-columns: minmax(0, 1fr); }
.tel__pair { display: flex; align-items: center; gap: 4px; min-width: 0; padding: 4px 6px 4px 2px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface-2); color: var(--ink); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.tel__pair-text { display: grid; min-width: 0; line-height: 18px; }
.tel__pair-text > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tel__glyph { flex: none; }
.tel__glyph-mine { fill: var(--ink-muted); }
.tel__glyph-theirs { fill: none; stroke: var(--ink-muted); stroke-width: 1; }
.tel__glyph-link { fill: none; stroke: var(--ink); stroke-width: 1.5; }
.tel__glyph-dot { fill: var(--ink); }
.tel__pair[aria-checked='true'] .tel__glyph-link { stroke: var(--accent); }
.tel__pair[aria-checked='true'] .tel__glyph-dot { fill: var(--accent); }
.tel__pair:disabled .tel__glyph-link { stroke: var(--ink-disabled); }
.tel__pair:disabled .tel__glyph-dot, .tel__pair:disabled .tel__glyph-mine { fill: var(--ink-disabled); }
.tel__pair:disabled .tel__glyph-theirs { stroke: var(--ink-disabled); }
.tel__pair:hover:not(:disabled) { border-color: var(--border-strong); }
.tel__pair[aria-checked='true'] { border-color: var(--accent); background: var(--accent-tint); color: var(--accent-text); }
.tel__pair:disabled { color: var(--ink-disabled); cursor: default; }
.tel__pair:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
</style>
