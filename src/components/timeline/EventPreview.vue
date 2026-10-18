<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import type { EffectiveEvent, Lane, Precision } from '@/api/timeline'
import { listTypes, type EffectiveType } from '@/api/world'
import EntityShape from '@/components/db/EntityShape.vue'
import { CLOSE, OPEN, splitSegments } from '@/db/mentionToken'
import { labelNow, useLabel } from '@/i18n/label'
import { formatDate } from '@/timeline/date'
import { useToastStore } from '@/stores/toast'

const props = defineProps<{
  event: EffectiveEvent | null
  lanes: Lane[]
  entries: { id: string; name: string; typeId: string }[]
  /** Database page of the event's place. Null when the event has no place. */
  dbPath: string | null
  group: boolean
}>()

const emit = defineEmits<{ edit: []; delete: [] }>()

const label = useLabel()
const toast = useToastStore()
const types = ref<EffectiveType[]>([])

const precisionNames = computed<Record<Precision, string>>(() => ({
  year: label('年', 'Year'),
  month: label('月', 'Month'),
  day: label('日', 'Day'),
  hour: label('時', 'Hour'),
}))

const item = computed(() => props.event)
const inherited = computed(() => item.value !== null && item.value.source !== 'own')
const deletable = computed(() => item.value?.source === 'own')

onMounted(async () => {
  try {
    types.value = (await listTypes()) ?? []
  } catch (e) {
    toast.pushError(e, labelNow('無法載入類型。', 'Could not load types.'))
  }
})

function entryName(id: string): string {
  return props.entries.find((e) => e.id === id)?.name ?? ''
}

function markOf(entryId: string): { shape: string; color: string } {
  const typeId = props.entries.find((e) => e.id === entryId)?.typeId
  const type = types.value.find((t) => t.entryType.id === typeId)?.entryType
  return { shape: type?.shape ?? 'circle', color: type?.color ?? '' }
}

/** Mention tokens become the name they point to. Stray markers are dropped. */
function plainDescription(stored: string): string {
  return splitSegments(stored)
    .map((seg) => {
      if ('text' in seg) return seg.text.split(OPEN).join('').split(CLOSE).join('')
      return entryName(seg.token.kind === 'entry' ? seg.token.entryId : seg.token.holderId)
    })
    .join('')
}

function isOverridden(...fields: string[]): boolean {
  return fields.some((field) => item.value?.overriddenFields.includes(field))
}

const lane = computed(() => {
  const laneId = item.value?.event.laneId
  return props.lanes.find((candidate) => candidate.id === laneId) ?? null
})

const rangeText = computed(() => {
  const event = item.value?.event
  if (!event?.start) return label('未排程', 'Unscheduled')
  return event.end
    ? `${formatDate(event.start, event.precision)} – ${formatDate(event.end, event.precision)}`
    : formatDate(event.start, event.precision)
})

const precisionText = computed(() => {
  const precision = item.value?.event.precision
  return precision ? precisionNames.value[precision] : label('依已填欄位', 'From filled fields')
})

const placeText = computed(() => {
  const id = item.value?.event.locationEntryId
  return id ? entryName(id) || label('（已移除）', '(Removed)') : label('（未設定）', '(None)')
})

const description = computed(() => {
  const stored = item.value?.event.description
  return stored ? plainDescription(stored) : ''
})
</script>

<template>
  <section class="ep" :aria-label="label('事件預覽', 'Event preview')">
    <template v-if="item">
      <header class="ep__head">
        <span v-if="inherited" class="nl-tag">{{ label('↓ 群組', '↓ Group') }}</span>
        <h2 class="ep__title">{{ item.event.title }}</h2>
        <span v-if="isOverridden('title')" class="nl-tag">{{ label('覆寫', 'Override') }}</span>
      </header>

      <dl class="ep__rows">
        <div class="ep__row">
          <dt>{{ label('軌道', 'Lane') }}</dt>
          <dd>
            <template v-if="lane">
              {{ lane.name }}
              <span class="nl-tag">{{ lane.origin === 'group' ? label('群組', 'Group') : label('自有', 'Own') }}</span>
            </template>
            <template v-else>{{ label('（無軌道）', '(No lane)') }}</template>
            <span v-if="isOverridden('laneId')" class="nl-tag">{{ label('覆寫', 'Override') }}</span>
          </dd>
        </div>
        <div class="ep__row">
          <dt>{{ label('日期', 'Date') }}</dt>
          <dd class="ep__mono">
            {{ rangeText }}
            <span v-if="isOverridden('start', 'end')" class="nl-tag">{{ label('覆寫', 'Override') }}</span>
          </dd>
        </div>
        <div class="ep__row">
          <dt>{{ label('精度', 'Precision') }}</dt>
          <dd>
            {{ precisionText }}
            <span v-if="isOverridden('precision')" class="nl-tag">{{ label('覆寫', 'Override') }}</span>
          </dd>
        </div>
        <div class="ep__row">
          <dt>{{ label('地點', 'Place') }}</dt>
          <dd>
            {{ placeText }}
            <span v-if="isOverridden('locationEntryId')" class="nl-tag">{{ label('覆寫', 'Override') }}</span>
          </dd>
        </div>
        <div class="ep__row">
          <dt>{{ label('參與者', 'Participants') }}</dt>
          <dd>
            <ul v-if="item.event.participants.length" class="ep__people">
              <li v-for="id in item.event.participants" :key="id">
                <EntityShape :shape="markOf(id).shape" :color="markOf(id).color" :size="10" />
                <span>{{ entryName(id) || label('（已移除）', '(Removed)') }}</span>
              </li>
            </ul>
            <template v-else>{{ label('（無）', '(None)') }}</template>
            <span v-if="isOverridden('participants')" class="nl-tag">{{ label('覆寫', 'Override') }}</span>
          </dd>
        </div>
      </dl>

      <div v-if="description" class="ep__desc">
        <h3 class="ep__sub">{{ label('描述', 'Description') }}</h3>
        <p>{{ description }}</p>
        <span v-if="isOverridden('description')" class="nl-tag">{{ label('覆寫', 'Override') }}</span>
      </div>

      <footer class="ep__actions">
        <button type="button" class="nl-btn nl-btn--sm nl-btn--secondary" @click="emit('edit')">
          {{ label('編輯', 'Edit') }}
        </button>
        <button v-if="deletable" type="button" class="nl-btn nl-btn--sm nl-btn--ghost ep__delete" @click="emit('delete')">
          {{ label('刪除', 'Delete') }}
        </button>
      </footer>

      <RouterLink v-if="dbPath" class="ep__open" :to="dbPath">
        {{ group ? label('在群組設定庫開啟', 'Open in group database') : label('在設定庫開啟', 'Open in database') }}
      </RouterLink>
    </template>
    <p v-else class="ep__empty">{{ label('選取一個事件以預覽', 'Select an event to preview') }}</p>
  </section>
</template>

<style scoped>
.ep { display: grid; gap: var(--space-3); align-content: start; }
.ep__head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.ep__title { flex: 1; min-width: 0; margin: 0; font-size: 15px; font-weight: 600; line-height: 20px; color: var(--ink); overflow-wrap: anywhere; }
.ep__rows { display: grid; gap: var(--space-2); margin: 0; }
.ep__row { display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: var(--space-2); align-items: baseline; }
.ep__row dt { color: var(--ink-muted); font-size: 12px; line-height: 16px; }
.ep__row dd { margin: 0; color: var(--ink); font-size: 13px; line-height: 18px; overflow-wrap: anywhere; }
.ep__row .nl-tag { margin-left: 6px; }
.ep__mono { font-family: var(--font-mono); font-size: 11px; }
.ep__people { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.ep__people li { display: flex; align-items: center; gap: 6px; }
.ep__desc { display: grid; gap: var(--space-1); }
.ep__sub { margin: 0; color: var(--ink-muted); font-size: 12px; font-weight: 600; line-height: 16px; }
.ep__desc p { margin: 0; color: var(--ink); font-size: 13px; line-height: 20px; white-space: pre-line; overflow-wrap: anywhere; }
.ep__actions { display: flex; align-items: center; gap: var(--space-2); }
.ep__delete { color: var(--danger); }
.ep__open { color: var(--ink-muted); font-size: 12px; }
.ep__empty { margin: 0; color: var(--ink-muted); font-size: 13px; line-height: 18px; }
</style>
