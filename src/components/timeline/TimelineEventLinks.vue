<script setup lang="ts">
import { nameFinder } from '@/utils/names'
import { computed, ref, useId } from 'vue'
import { X } from 'lucide-vue-next'
import type { EffectiveEvent, EventDate, EventLink, EventSide } from '@/api/timeline'
import { useLabel } from '@/i18n/label'
import ItemRow from '@/components/ItemRow.vue'
import { useEventLinksStore } from '@/stores/eventLinks'
import { formatDate } from '@/timeline/date'

/** Links of the selected event. Adding needs a scheduled own event, and group events cannot be linked in a project. */
const props = defineProps<{
  event: EffectiveEvent
  events: EffectiveEvent[]
  links: EventLink[]
}>()

const label = useLabel()
const store = useEventLinksStore()
const uid = useId()

const id = computed(() => props.event.event.id)
const query = ref('')
const picked = ref<string | null>(null)
const mySide = ref<EventSide>('start')
const theirSide = ref<EventSide>('start')

const inherited = computed(() => props.event.source !== 'own')
const unscheduled = computed(() => props.event.event.start === null)
const blocked = computed(() => inherited.value || unscheduled.value)
const reason = computed(() => {
  if (inherited.value) return label('群組事件不能連結', 'Group events cannot be linked')
  if (unscheduled.value) return label('請先設定開始日期', 'Set a start date first')
  return undefined
})

const sideChoices = computed(() => [
  { value: 'start' as const, label: label('開始', 'Start') },
  { value: 'end' as const, label: label('結束', 'End') },
])
const SIDE_WORDS = { start: ['開始', 'start'], end: ['結束', 'end'] } as const
/** Both sides named, since a link has no direction: "this start · their end". */
const shortSides = (mine: EventSide, theirs: EventSide) =>
  label(`本事件${SIDE_WORDS[mine][0]} · 對方${SIDE_WORDS[theirs][0]}`, `this ${SIDE_WORDS[mine][1]} · their ${SIDE_WORDS[theirs][1]}`)
/** One phrase per row: "this event's start · target's end". */
const sidesText = (mine: EventSide, theirs: EventSide) =>
  label(`本事件的${SIDE_WORDS[mine][0]} · 對象的${SIDE_WORDS[theirs][0]}`, `this event's ${SIDE_WORDS[mine][1]} · target's ${SIDE_WORDS[theirs][1]}`)

function titleOf(entryId: string): string {
  return props.events.find((e) => e.event.id === entryId)?.event.title ?? entryId
}

/** The links of this event, seen from its side. */
const rows = computed(() =>
  props.links
    .filter((link) => link.aEntryId === id.value || link.bEntryId === id.value)
    .map((link) =>
      link.aEntryId === id.value
        ? { id: link.id, name: titleOf(link.bEntryId), mine: link.aSide, theirs: link.bSide }
        : { id: link.id, name: titleOf(link.aEntryId), mine: link.bSide, theirs: link.aSide },
    ),
)

// shortcut: nearness ignores calendar differences (30-day months, 12 per year); good enough to rank candidates.
const dayKey = (d: EventDate) => d.year * 372 + ((d.month ?? 1) - 1) * 31 + (d.day ?? 1)

/** The four own, scheduled events nearest in time to this one, matched by name. */
const candidates = computed(() => {
  const found = nameFinder(query.value)
  const here = props.event.event.start === null ? 0 : dayKey(props.event.event.start)
  const away = (e: EffectiveEvent) => Math.abs(dayKey(e.event.start!) - here)
  return props.events
    .filter((e) => e.event.id !== id.value && e.source === 'own' && e.event.start !== null)
    .filter((e) => found(e.event.title))
    .sort((a, b) => away(a) - away(b))
    .slice(0, 4)
})

async function add() {
  if (picked.value === null || blocked.value) return
  if (await store.create(id.value, mySide.value, picked.value, theirSide.value)) {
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
        <ItemRow :name="row.name" :end="shortSides(row.mine, row.theirs)" :tip="sidesText(row.mine, row.theirs)">
          <template #trailing>
            <button
              type="button"
              class="nl-btn nl-btn--xs nl-btn--ghost"
              :disabled="inherited"
              :aria-label="label(`移除與 ${row.name} 的連結`, `Remove link to ${row.name}`)"
              @click="store.remove(row.id)"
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
      <label class="tel__label" :for="`${uid}-search`">{{ label('搜尋事件', 'Find event') }}</label>
      <input :id="`${uid}-search`" v-model="query" class="nl-input" type="search" :disabled="blocked" @keydown.enter.prevent />
      <ul class="tel__candidates" role="listbox" :aria-label="label('可連結的事件', 'Events to link')">
        <li v-for="c in candidates" :key="c.event.id" role="presentation">
          <ItemRow
            as="button"
            type="button"
            role="option"
            :name="c.event.title"
            :end="formatDate(c.event.start!, c.event.precision)"
            :selected="picked === c.event.id"
            :disabled="blocked"
            @click="picked = c.event.id"
          />
        </li>
      </ul>

      <div class="tel__side">
        <span class="tel__label">{{ label('本事件的', 'This event\'s') }}</span>
        <div class="nl-seg" role="radiogroup" :aria-label="label('本事件端點', 'This event side')">
          <button
            v-for="c in sideChoices"
            :key="c.value"
            type="button"
            role="radio"
            class="nl-seg__item"
            :aria-checked="mySide === c.value"
            :disabled="blocked"
            @click="mySide = c.value"
          >{{ c.label }}</button>
        </div>
      </div>
      <div class="tel__side">
        <span class="tel__label">{{ label('對象的', 'Target\'s') }}</span>
        <div class="nl-seg" role="radiogroup" :aria-label="label('對象端點', 'Target side')">
          <button
            v-for="c in sideChoices"
            :key="c.value"
            type="button"
            role="radio"
            class="nl-seg__item"
            :aria-checked="theirSide === c.value"
            :disabled="blocked"
            @click="theirSide = c.value"
          >{{ c.label }}</button>
        </div>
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
.tel__candidates { display: grid; gap: 2px; max-height: 30vh; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
.tel__side { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
</style>
