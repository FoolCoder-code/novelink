<script setup lang="ts">
import { computed } from 'vue'
import type { RelationAlias } from '@/api/timeline'
import { useLabel } from '@/i18n/label'
import UiButton from '@/ui/UiButton.vue'
import UiIcon from '@/ui/UiIcon.vue'
import UiInput from '@/ui/UiInput.vue'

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
  <ul :id="listId" class="rt__names" :aria-label="listLabel">
    <li v-for="(alias, i) in shown" :key="alias.id" class="rt__name">
      <UiInput
        v-if="editable"
        type="text"
        class="rt__name-input"
        :model-value="alias.text"
        :aria-label="`${label('重新命名', 'Rename')} ${alias.text}`"
        @change="emit('rename', alias, $event)"
      />
      <span v-else class="rt__name-text" :title="alias.text">{{ alias.text }}</span>
      <UiButton
        v-if="mentionOf(alias, i)"
        variant="ghost"
        :aria-label="`${label('複製引用', 'Copy')} ${mentionOf(alias, i)}`"
        @click="emit('copy', mentionOf(alias, i)!)"
      >
        {{ label('複製', 'Copy') }}
      </UiButton>
      <UiButton
        v-if="editable"
        variant="ghost"
        class="rt__name-remove"
        :aria-label="`${label('移除關係別名', 'Remove')} ${alias.text}`"
        @click="emit('remove', alias)"
      >
        <UiIcon name="close" :size="12" />
      </UiButton>
    </li>
  </ul>
  <UiButton
    v-if="collapsible"
    variant="ghost"
    class="rt__more"
    :aria-expanded="expanded ? 'true' : 'false'"
    :aria-controls="listId"
    @click="emit('toggle')"
  >
    {{ expanded ? label('收合', 'Collapse') : `${label('展開', 'Show all')} ${values.length}` }}
  </UiButton>
</template>

<style scoped>
.rt__names { display: flex; flex-direction: column; max-width: 240px; margin: 0; padding: 0; list-style: none; border: 1px solid var(--cat-line); }
.rt__name { display: flex; align-items: center; gap: var(--cat-space-2); min-height: var(--cat-control-h); padding: var(--cat-space-1) var(--cat-space-2); border-bottom: 1px solid var(--cat-line-soft); white-space: nowrap; }
.rt__name:last-child { border-bottom: 0; }
.rt__name-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.rt__name-input { flex: 1; min-width: 0; }
.rt__name-remove { flex: none; padding: 0 var(--cat-space-2); }
.rt__more { margin-top: var(--cat-space-1); }
</style>
