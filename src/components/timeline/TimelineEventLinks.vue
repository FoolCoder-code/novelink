<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { X } from 'lucide-vue-next'
import type { EffectiveEvent, EventLink, EventSide } from '@/api/timeline'
import { useLabel } from '@/i18n/label'
import { useEventLinksStore } from '@/stores/eventLinks'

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
const sideName = (side: EventSide) => sideChoices.value.find((c) => c.value === side)?.label ?? side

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

/** Own, scheduled events other than this one, matched by name. */
const candidates = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.events
    .filter((e) => e.event.id !== id.value && e.source === 'own' && e.event.start !== null)
    .filter((e) => e.event.title.toLowerCase().includes(q))
    .slice(0, 8)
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
      <li v-for="row in rows" :key="row.id" class="tel__row">
        <span class="tel__name">{{ row.name }}</span>
        <span class="tel__sides">{{ sideName(row.mine) }} → {{ sideName(row.theirs) }}</span>
        <button
          type="button"
          class="nl-btn nl-btn--xs nl-btn--ghost"
          :disabled="inherited"
          :aria-label="label(`移除與 ${row.name} 的連結`, `Remove link to ${row.name}`)"
          @click="store.remove(row.id)"
        ><X :size="14" aria-hidden="true" /></button>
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
      <input :id="`${uid}-search`" v-model="query" class="nl-input" type="search" :disabled="blocked" />
      <ul class="tel__candidates" :aria-label="label('可連結的事件', 'Events to link')">
        <li v-for="c in candidates" :key="c.event.id">
          <button
            type="button"
            class="nl-btn nl-btn--xs nl-btn--ghost"
            :aria-pressed="picked === c.event.id"
            :disabled="blocked"
            @click="picked = c.event.id"
          >{{ c.event.title }}</button>
        </li>
      </ul>

      <div class="tel__side">
        <span class="tel__label">{{ label('本事件', 'This event') }}</span>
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
        <span class="tel__label">{{ label('對象', 'Target') }}</span>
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
.tel__list { display: grid; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
.tel__row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: var(--space-2); font-size: 12px; }
.tel__name { min-width: 0; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tel__sides { color: var(--ink-muted); white-space: nowrap; }
.tel__add { display: grid; gap: var(--space-2); }
.tel__label { font-size: 12px; color: var(--ink-muted); }
.tel__candidates { display: flex; flex-wrap: wrap; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
.tel__side { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
</style>
