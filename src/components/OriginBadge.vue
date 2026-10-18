<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'

export type Origin = 'group' | 'project'

const props = defineProps<{
  origin: Origin
  /** Replaces the default 群組 / 專案 text, for example with the group's name. */
  text?: string
}>()

const label = useLabel()
const originName = computed(() => (props.origin === 'group' ? label('群組', 'Group') : label('專案', 'Project')))
const shown = computed(() => props.text ?? originName.value)
</script>

<template>
  <span class="ob" :class="`ob--${origin}`">
    <ArrowDown v-if="origin === 'group'" class="ob__arrow" :size="11" aria-hidden="true" />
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
.ob__text { overflow: hidden; text-overflow: ellipsis; }
.ob--group { --ob-edge: var(--accent-text); --ob-fill: var(--accent-tint); }
.ob--project { --ob-edge: var(--border-strong); --ob-fill: var(--surface-2); }
.ob__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
