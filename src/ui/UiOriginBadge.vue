<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import UiIcon from './UiIcon.vue'
import type { IconName } from './icons'

export type Origin = 'group' | 'project' | 'overridden' | 'timeline'

const props = withDefaults(
  defineProps<{
    origin: Origin
    /** The origin is the level of the open view: accent for group or project, gray otherwise. */
    current?: boolean
    /** Replaces the default origin text, for example with the group's name. */
    text?: string
  }>(),
  { current: false },
)

const label = useLabel()
const originName = computed(() => {
  if (props.origin === 'group') return label('群組', 'Group')
  if (props.origin === 'project') return label('專案', 'Project')
  if (props.origin === 'timeline') return label('時間軸', 'Timeline')
  return label('已覆寫', 'Overridden')
})
const icon = computed<IconName>(() => ({ group: 'download', project: 'bookmark', overridden: 'pen', timeline: 'clock' } as const)[props.origin])
const shown = computed(() => props.text ?? originName.value)
</script>

<template>
  <span class="ob" :class="[`ob--${origin}`, { 'ob--current': current }]" :data-origin="origin" :data-current="current ? 'true' : undefined" data-ui="origin-badge">
    <UiIcon :name="icon" :size="11" class="ob__icon" />
    <span v-if="text" class="ob__sr">{{ originName }}: </span>
    <span class="ob__text">{{ shown }}</span>
  </span>
</template>

<style scoped>
/* The origin is told by its icon and its frame, not by a hue: the open view's own origin is inverted, an override is dashed. */
.ob {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--cat-space-1);
  box-sizing: border-box;
  height: 20px;
  max-width: 100%;
  padding: 0 var(--cat-space-2);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
  font: 500 var(--cat-text-sm) / 1 var(--cat-font-mono);
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.ob__icon { flex: none; }
.ob__text { overflow: hidden; text-overflow: ellipsis; }
.ob--overridden { border-style: dashed; }
.ob--current { background: var(--cat-sel); color: var(--cat-sel-ink); }
.ob__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
