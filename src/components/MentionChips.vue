<script setup lang="ts">
import { computed } from 'vue'
import type { Resolution } from '@/api/mention'
import { findMentions } from '@/db/mention'
import { useLabel } from '@/i18n/label'
import { useMentionResolution } from './useMentionResolution'

const props = defineProps<{ text: string }>()
const label = useLabel()
const byRaw = useMentionResolution(computed(() => props.text), 0)

interface Chip {
  raw: string
  text: string
  broken: boolean
}

/** One chip per distinct mention, in order of first appearance. */
const chips = computed<Chip[]>(() => {
  const seen = new Set<string>()
  const out: Chip[] = []
  for (const { raw } of findMentions(props.text)) {
    if (seen.has(raw)) continue
    seen.add(raw)
    const found: Resolution | undefined = byRaw.value[raw]
    const resolved = found?.status === 'resolved'
    out.push({ raw, text: resolved ? found.display : raw, broken: found !== undefined && !resolved })
  }
  return out
})
</script>

<template>
  <ul v-if="chips.length" class="mt-chips" :aria-label="label('提及', 'Mentions')">
    <li v-for="chip in chips" :key="chip.raw" class="mt-chip" :class="{ 'is-broken': chip.broken }">
      <span class="mt-chip__raw">{{ chip.raw }}</span>
      <span v-if="!chip.broken" class="mt-chip__name">{{ chip.text }}</span>
      <span v-else class="mt-chip__name">{{ label('無法解析', 'Unresolved') }}</span>
    </li>
  </ul>
</template>

<style scoped>
.mt-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 0; padding: 0; list-style: none; }
.mt-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 2px 8px;
  border-radius: var(--radius-full);
  background: var(--accent-tint);
  color: var(--accent-text);
  font-size: 12px;
  line-height: 18px;
}
.mt-chip__raw { font-family: var(--font-mono); font-size: 11px; }
.mt-chip.is-broken {
  background: transparent;
  color: var(--danger);
  border: 1px dashed var(--danger);
}
</style>
