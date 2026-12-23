<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDownToLine, Bookmark, Clock, PenLine } from 'lucide-vue-next'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useLabel } from '@/i18n/label'
import { useSessionStore } from '@/stores/session'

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
const session = useSessionStore()
const { tidy } = useInterfaceLevel()
/** In a project without a group everything is the project's. */
const obvious = computed(() => tidy.value && props.origin === 'project' && session.info?.kind === 'project' && !session.info.groupId)
const originName = computed(() => {
  if (props.origin === 'group') return label('群組', 'Group')
  if (props.origin === 'project') return label('專案', 'Project')
  if (props.origin === 'timeline') return label('時間軸', 'Timeline')
  return label('已覆寫', 'Overridden')
})
const icon = computed(() => ({ group: ArrowDownToLine, project: Bookmark, overridden: PenLine, timeline: Clock })[props.origin])
const shown = computed(() => props.text ?? originName.value)
</script>

<template>
  <span v-if="!obvious" class="ob" :class="[`ob--${origin}`, { 'ob--current': current }]">
    <component :is="icon" class="ob__icon" :size="11" aria-hidden="true" />
    <span v-if="text" class="ob__sr">{{ originName }}: </span>
    <span class="ob__text">{{ shown }}</span>
  </span>
</template>

<style scoped>
.ob {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  height: 22px;
  max-width: 100%;
  padding: 0 8px;
  border: 1px solid var(--ob-edge);
  border-radius: var(--radius-sm);
  background: var(--ob-fill);
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  letter-spacing: .02em;
  white-space: nowrap;
}
.ob__icon { flex: none; }
.ob__text { overflow: hidden; text-overflow: ellipsis; }
.ob--group, .ob--project, .ob--timeline { --ob-edge: var(--border-strong); --ob-fill: var(--surface-2); }
.ob--group.ob--current, .ob--project.ob--current { --ob-edge: var(--accent-text); --ob-fill: var(--accent-tint); }
.ob--overridden { --ob-edge: var(--success); --ob-fill: var(--surface-2); }
.ob__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
