<script setup lang="ts">
import { computed } from 'vue'
import { Copy, X } from 'lucide-vue-next'
import type { RelationAlias } from '@/api/timeline'
import { useLabel } from '@/i18n/label'

const props = defineProps<{
  values: RelationAlias[]
  expanded: boolean
  editable: boolean
  listId: string
  listLabel: string
  mentionOf: (alias: RelationAlias, index: number) => string | null
}>()
const emit = defineEmits<{
  toggle: []
  rename: [alias: RelationAlias, event: Event]
  remove: [alias: RelationAlias]
  copy: [text: string]
}>()

const label = useLabel()
const PILL_PREVIEW = 1
const COLLAPSE_MIN = 2

const collapsible = computed(() => props.values.length >= COLLAPSE_MIN)
const shown = computed(() => (collapsible.value && !props.expanded ? props.values.slice(0, PILL_PREVIEW) : props.values))
</script>

<template>
  <ul v-if="shown.length > 0 || $slots.add" :id="listId" class="rt__names" :aria-label="listLabel">
    <li v-for="(alias, i) in shown" :key="alias.id" class="rt__name">
      <input
        v-if="editable"
        type="text"
        class="nl-input rt__name-input"
        :value="alias.text"
        :aria-label="`${label('重新命名', 'Rename')} ${alias.text}`"
        @change="emit('rename', alias, $event)"
      />
      <span v-else class="rt__name-text" :title="alias.text">{{ alias.text }}</span>
      <button
        v-if="mentionOf(alias, i)"
        type="button"
        class="nl-btn nl-btn--ghost nl-btn--xs"
        :aria-label="`${label('複製引用', 'Copy')} ${mentionOf(alias, i)}`"
        @click="emit('copy', mentionOf(alias, i)!)"
      >
        <Copy :size="12" aria-hidden="true" />
      </button>
      <button
        v-if="editable"
        type="button"
        class="nl-btn nl-btn--ghost nl-btn--xs rt__name-remove"
        :aria-label="`${label('移除關係別名', 'Remove')} ${alias.text}`"
        @click="emit('remove', alias)"
      >
        <X :size="12" aria-hidden="true" />
      </button>
    </li>
    <li v-if="$slots.add" class="rt__add-alias"><slot name="add" /></li>
  </ul>
  <button
    v-if="collapsible"
    type="button"
    class="nl-btn nl-btn--ghost nl-btn--xs rt__more"
    :aria-expanded="expanded ? 'true' : 'false'"
    :aria-controls="listId"
    @click="emit('toggle')"
  >
    {{ expanded ? label('收合', 'Collapse') : `${label('展開', 'Show all')} ${values.length}` }}
  </button>
</template>

<style scoped>
.rt__names {
  display: flex;
  flex-direction: column;
  width: 240px;
  max-width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
}
.rt__name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: var(--control-xs);
  padding: 2px 6px;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
.rt__name:last-child {
  border-bottom: 0;
}
/* The add row closes the same box: the aliases first, then one input line. */
.rt__add-alias {
  min-height: var(--control-xs);
  padding: 2px 6px;
}
.rt__name-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.rt__name-input {
  flex: 1;
  min-width: 0;
  height: var(--control-xs);
  font-size: 12px;
}
.rt__name-remove {
  flex: none;
}
.rt__more {
  margin-top: 4px;
}
</style>
