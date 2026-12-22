<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDownToLine, Bookmark, PenLine } from 'lucide-vue-next'
import type { TimelineOrigin } from '@/timeline/origin'
import { useLabel } from '@/i18n/label'

const props = defineProps<{ origin: TimelineOrigin; withText?: boolean }>()

const label = useLabel()

const parts = computed(() => {
  const table: Record<TimelineOrigin, { icon: typeof PenLine; text: string }> = {
    overridden: { icon: PenLine, text: label('覆寫', 'Overridden') },
    inherited: { icon: ArrowDownToLine, text: label('繼承', 'Inherited') },
    project: { icon: Bookmark, text: label('專案', 'Project') },
  }
  return table[props.origin]
})
</script>

<template>
  <span class="tlo" :title="parts.text">
    <component :is="parts.icon" :size="12" aria-hidden="true" />
    <span v-if="withText" class="tlo__text">{{ parts.text }}</span>
    <span v-else class="tlo__sr">{{ parts.text }}</span>
  </span>
</template>

<style scoped>
/* The hidden text is placed against this box. Without it, a long list of them stretches the whole page. */
.tlo { position: relative; display: inline-flex; align-items: center; gap: var(--space-1); color: var(--accent-text); }
.tlo__sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
