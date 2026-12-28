<script setup lang="ts">
import { computed } from 'vue'
import { mentionRefs, refKey } from '@/mention/anchors'
import { useLabel } from '@/i18n/label'
import { useMentionResolution } from './useMentionResolution'
import './mentionStyle.css'

const props = defineProps<{ text: string }>()
const label = useLabel()
const byKey = useMentionResolution(computed(() => props.text), 0)

interface Chip {
  key: string
  name: string
  handle: string
  broken: boolean
  /** An empty field, shown by its name. */
  empty: boolean
}

/** One chip per distinct mention, in order of first appearance. */
const chips = computed<Chip[]>(() =>
  mentionRefs(props.text).map((ref) => {
    const key = refKey(ref)
    const found = byKey.value[key]
    const broken = found !== undefined && found.status !== 'ok'
    return {
      key,
      name: found ? found.displayText || found.name : label('解析中', 'Resolving'),
      handle: found?.handle ?? '',
      broken,
      empty: !!found?.empty && !broken,
    }
  }),
)
</script>

<template>
  <ul v-if="chips.length" class="mt-chips" :aria-label="label('提及', 'Mentions')">
    <li v-for="chip in chips" :key="chip.key" class="mt-chip" :class="{ 'is-broken': chip.broken, 'is-empty': chip.empty }">
      <span v-if="chip.handle" class="mt-chip__raw">@{{ chip.handle }}</span>
      <span class="mt-chip__name">{{ chip.broken ? label('無法解析', 'Unresolved') : chip.name }}</span>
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
  background: var(--mention-bg, transparent);
  color: var(--mention-fg, inherit);
  text-decoration: var(--mention-deco, underline dotted currentColor);
  text-underline-offset: 3px;
  font-size: 12px;
  line-height: 18px;
}
.mt-chip__raw { font-family: var(--font-mono); font-size: 11px; }
.mt-chip.is-empty .mt-chip__name { color: var(--ink-muted); }
.mt-chip.is-broken {
  background: transparent;
  color: var(--danger);
  border: 1px dashed var(--danger);
  text-decoration: underline dashed var(--danger);
}
</style>
