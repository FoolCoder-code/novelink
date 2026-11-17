<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import type { RelRow } from './relationRows'
import { holdsNoAliases, isLocked } from './relationRules'
import UiIcon from '@/ui/UiIcon.vue'
import UiSwitch from '@/ui/UiSwitch.vue'

const props = defineProps<{ row: RelRow; entryId: string; otherName: string }>()
defineEmits<{ toggle: [] }>()

const label = useLabel()
</script>

<template>
  <td class="rt__aliases-cell">
    <span
      v-if="holdsNoAliases(row, entryId)"
      class="rt__no-aliases"
      role="img"
      :aria-label="label('此端沒有稱呼', 'No aliases on this side')"
      :title="label('此端沒有稱呼', 'No aliases on this side')"
    >
      <UiIcon name="close" :size="14" />
    </span>
    <UiSwitch
      v-else-if="!isLocked(row)"
      data-testid="aliases-switch"
      :aria-label="`${row.relation.kind} · ${otherName} ${label('稱呼', 'Aliases')}`"
      :model-value="row.relation.aliasesEnabled"
      @update:model-value="$emit('toggle')"
    />
  </td>
</template>
