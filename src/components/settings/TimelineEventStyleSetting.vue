<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import InfoTip from '@/components/InfoTip.vue'
import TimelineEventStylePreview from '@/components/settings/TimelineEventStylePreview.vue'
import { CORE_FILLS, CROWDINGS, EVENT_DESIGNS, GROUPINGS, LINK_BY_NAMES, useTimelineLayoutStore, type CoreFill, type LinkByName } from '@/stores/timelineLayout'
import type { Crowding, EventDesign, Grouping } from '@/timeline/layout'

const layout = useTimelineLayoutStore()
const label = useLabel()
const designs = ref<HTMLElement>()
const packings = ref<HTMLElement>()
const merges = ref<HTMLElement>()
const fills = ref<HTMLElement>()
const byNames = ref<HTMLElement>()
/** The card design draws no core box, so the core's fill and tint do nothing there. */
const cardDesign = computed(() => layout.eventDesign === 'card')
const cardReason = computed(() => label('名稱卡設計沒有核心框，這兩項不影響它', 'The card design has no core box, so these two do not change it'))

const designText = computed<Record<EventDesign, string>>(() => ({
  core: label('核心＋標籤', 'Core and tag'),
  triangle: label('核心＋標籤＋三角形', 'Core, tag and triangle'),
  card: label('名稱卡＋時間軌', 'Card and rail'),
}))
const crowdingText = computed<Record<Crowding, string>>(() => ({
  stack: label('堆疊成多列', 'Stack rows'),
  time: label('按時間排列', 'Pack by time'),
}))

const groupingText = computed<Record<Grouping, string>>(() => ({
  beam: label('合併成 I 字', 'Merge as an I-beam'),
  chip: label('合併成計數塊', 'Merge as a count'),
  off: label('不合併', 'Do not merge'),
}))

const fillText = computed<Record<CoreFill, string>>(() => ({
  ends: label('短核心：只留兩端', 'Short core: ends only'),
  solid: label('短核心：實心', 'Short core: solid'),
  outline: label('短核心：外框', 'Short core: framed'),
}))

const byNameText = computed<Record<LinkByName, string>>(() => ({
  gap: label('連結線：名稱讓開', 'Links: name moves aside'),
  behind: label('連結線：從名稱下穿過', 'Links: run under the name'),
}))
const byNameReason = computed(() => label('名稱卡設計的名稱都在卡片裡，旁邊沒有名稱', 'In the card design every name is in its card, none beside a core'))

const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/** Arrow keys move the choice in a group of radios and focus it, as the segmented controls do elsewhere. */
async function onKeydown<T>(e: KeyboardEvent, options: readonly T[], index: number, pick: (value: T) => Promise<void>, group: HTMLElement | undefined) {
  const step = keys[e.key]
  if (step === undefined) return
  e.preventDefault()
  const next = (index + step + options.length) % options.length
  await pick(options[next]!)
  await nextTick()
  group?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
}
</script>

<template>
  <SettingsCard
    heading-id="settings-event-style"
    :title="label('事件外觀', 'Event look')"
    :info="label('核心是事件的確切時間；名稱放不進核心時放在旁邊的框裡。按時間排列時，軌道較矮，放不下的名稱改在滑過時顯示。合併時，比目前尺度短、彼此相近的 3 個以上同類事件，在軌道最上方合成一個，放大到它們自己的尺度才逐一顯示', 'The core is the event\'s exact time; a name with no room in it goes in a frame beside it. Packed by time, lanes stay short and a name with no room shows on hover. Merged, three or more close events of one length, shorter than the view\'s unit, become one at the top of the lane until you zoom in to their own scale')"
  >
    <TimelineEventStylePreview />
    <div class="nl-event-style">
      <div ref="designs" class="nl-seg" role="radiogroup" :aria-label="label('事件設計', 'Event design')">
        <button
          v-for="(value, index) in EVENT_DESIGNS"
          :key="value"
          type="button"
          role="radio"
          class="nl-seg__item"
          :aria-checked="layout.eventDesign === value"
          :tabindex="layout.eventDesign === value ? 0 : -1"
          @click="layout.setEventDesign(value)"
          @keydown="onKeydown($event, EVENT_DESIGNS, index, layout.setEventDesign, designs)"
        >{{ designText[value] }}</button>
      </div>
      <div ref="packings" class="nl-seg" role="radiogroup" :aria-label="label('擁擠時', 'When crowded')">
        <button
          v-for="(value, index) in CROWDINGS"
          :key="value"
          type="button"
          role="radio"
          class="nl-seg__item"
          :aria-checked="layout.crowding === value"
          :tabindex="layout.crowding === value ? 0 : -1"
          @click="layout.setCrowding(value)"
          @keydown="onKeydown($event, CROWDINGS, index, layout.setCrowding, packings)"
        >{{ crowdingText[value] }}</button>
      </div>
      <div ref="merges" class="nl-seg" role="radiogroup" :aria-label="label('短事件', 'Short events')">
        <button
          v-for="(value, index) in GROUPINGS"
          :key="value"
          type="button"
          role="radio"
          class="nl-seg__item"
          :aria-checked="layout.grouping === value"
          :tabindex="layout.grouping === value ? 0 : -1"
          @click="layout.setGrouping(value)"
          @keydown="onKeydown($event, GROUPINGS, index, layout.setGrouping, merges)"
        >{{ groupingText[value] }}</button>
      </div>
      <div
        ref="fills"
        class="nl-seg"
        :class="{ 'nl-locked': cardDesign }"
        role="radiogroup"
        :aria-label="label('放不下名稱的核心', 'A core too short for its name')"
        :aria-disabled="cardDesign ? 'true' : undefined"
        :inert="cardDesign"
      >
        <button
          v-for="(value, index) in CORE_FILLS"
          :key="value"
          type="button"
          role="radio"
          class="nl-seg__item"
          :aria-checked="layout.coreFill === value"
          :tabindex="layout.coreFill === value ? 0 : -1"
          @click="layout.setCoreFill(value)"
          @keydown="onKeydown($event, CORE_FILLS, index, layout.setCoreFill, fills)"
        >{{ fillText[value] }}</button>
      </div>
      <div
        ref="byNames"
        class="nl-seg"
        :class="{ 'nl-locked': cardDesign }"
        role="radiogroup"
        :aria-label="label('名稱在旁邊時的連結線', 'Links beside a name')"
        :aria-disabled="cardDesign ? 'true' : undefined"
        :title="cardDesign ? byNameReason : undefined"
        :inert="cardDesign"
      >
        <button
          v-for="(value, index) in LINK_BY_NAMES"
          :key="value"
          type="button"
          role="radio"
          class="nl-seg__item"
          :aria-checked="layout.linkByName === value"
          :tabindex="layout.linkByName === value ? 0 : -1"
          @click="layout.setLinkByName(value)"
          @keydown="onKeydown($event, LINK_BY_NAMES, index, layout.setLinkByName, byNames)"
        >{{ byNameText[value] }}</button>
      </div>
      <div class="nl-switch" :class="{ 'nl-locked': cardDesign }" :aria-disabled="cardDesign ? 'true' : undefined">
        <label for="timeline-deep-tint">{{ label('核心加深底色', 'Deeper core tint') }}</label>
        <InfoTip :text="cardDesign ? cardReason : label('區間核心的底色改深，寬窄一致', 'Range cores get a deeper tint, the same at every width')" />
        <button
          id="timeline-deep-tint"
          type="button"
          role="switch"
          class="nl-switch__track"
          :aria-checked="layout.deepTint"
          :aria-disabled="cardDesign ? 'true' : undefined"
          :inert="cardDesign"
          @click="layout.setDeepTint(!layout.deepTint)"
        />
      </div>
    </div>
  </SettingsCard>
</template>

<style scoped>
.nl-event-style { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--space-2); }
</style>
