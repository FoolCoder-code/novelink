<script setup lang="ts">
import { computed } from 'vue'
import type { EffectiveEvent, EventDate, EventLink } from '@/api/timeline'
import TimelineBlock from '@/components/timeline/TimelineBlock.vue'
import { useLabel } from '@/i18n/label'
import { ordinal } from '@/timeline/date'
import { GREGORIAN } from '@/timeline/rulesetMath'

const label = useLabel()

const on = (month: number, day: number): EventDate => ({ year: 2024, month, day, hour: null })
function sample(id: string, title: string, start: EventDate, end: EventDate | null): EffectiveEvent {
  const event = { id, title, laneId: null, rulesetId: null, start, end, precision: 'day' as const, sceneId: null, image: null, createdAt: 0, updatedAt: 0 }
  return { event, source: 'own', overriddenFields: [] }
}

/**
 * One of each case the choices change: a long event whose name fits its core, one overlapping it, a short one whose
 * name does not fit, a point, and three close one-day events that merge, with a link from the short one's end past its name to them.
 */
const events = computed(() => [
  sample('long', label('遠征北境', 'Northern march'), on(1, 3), on(2, 14)),
  sample('overlap', label('圍城', 'Siege'), on(2, 1), on(2, 24)),
  sample('short', label('簽約', 'Pact'), on(2, 26), on(2, 28)),
  sample('point', label('登基', 'Crowning'), on(3, 9), null),
  sample('run-1', label('密談', 'Talk'), on(3, 24), on(3, 24)),
  sample('run-2', label('密談', 'Talk'), on(3, 26), on(3, 26)),
  sample('run-3', label('密談', 'Talk'), on(3, 28), on(3, 28)),
])
const LINKS: EventLink[] = [{ id: 'preview-link', aEntryId: 'short', aSide: 'end', bEntryId: 'run-1', bSide: 'start' }]
/** Its own id, so the fold locks an open project keeps for Gregorian never fold the sample. */
const RULESET = { ...GREGORIAN, id: 'event-look-preview' }
const VIEW_START = ordinal(on(1, 1)) - 0.01
const NO_LANES: never[] = []
const NO_NEIGHBORS = { previous: null, next: null }
const NO_SAVE = { waitIfSaving: () => false, formBlocks: () => false, saveIssue: () => null, commitSpan: async () => false }
const description = computed(() =>
  label(
    '目前事件外觀的範例時間軸：一個放得進名稱的長事件與一個和它重疊的事件、一個放不下名稱的短事件、一個單點事件、三個相近的一天事件，以及一條從短事件經過它的名稱連到這三個事件的連結線',
    'A sample timeline in the current event look: a long event with its name inside and one overlapping it, a short event with no room for its name, a point event, three close one-day events, and a link from the short event past its name to those three',
  ),
)
</script>

<template>
  <div class="nl-event-preview" role="img" :aria-label="description">
    <div inert aria-hidden="true">
      <TimelineBlock
        :events="events"
        :lanes="NO_LANES"
        :ruleset="RULESET"
        :links="LINKS"
        :hidden-lanes="NO_LANES"
        timeline
        :selected-id="null"
        :has-selection="false"
        :neighbors="NO_NEIGHBORS"
        scale="month"
        :zoom="0.7"
        :view-start="VIEW_START"
        sort="date"
        :project-scope="false"
        :draft="null"
        :editing-id="null"
        :centre-draft="false"
        :scroller="null"
        caption=""
        :span-save="NO_SAVE"
      />
    </div>
  </div>
</template>

<style scoped>
.nl-event-preview { min-width: 0; overflow: hidden; }
.nl-event-preview :deep(.tlv__axis-head) { display: none; }
</style>
