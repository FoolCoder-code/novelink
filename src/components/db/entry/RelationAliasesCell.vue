<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { useLabel } from '@/i18n/label'
import type { RelRow } from './relationRows'
import { holdsNoAliases, isLocked } from './relationRules'

const props = defineProps<{ row: RelRow; entryId: string; otherName: string }>()
defineEmits<{ toggle: [] }>()

const label = useLabel()
</script>

<template>
  <td role="cell" class="rt__aliases-cell">
    <span
      v-if="holdsNoAliases(row, entryId)"
      class="rt__no-aliases"
      role="img"
      :aria-label="label('此端沒有別名', 'No aliases on this side')"
      :title="label('此端沒有別名', 'No aliases on this side')"
    >
      <X :size="14" aria-hidden="true" />
    </span>
    <template v-else-if="!isLocked(row)">
      <span class="rt__cell-label" aria-hidden="true">{{ label('別名', 'Aliases') }}</span>
      <button
        type="button"
        role="switch"
        class="nl-switch__track"
        data-testid="aliases-switch"
        :aria-label="`${row.relation.kind} · ${otherName} ${label('別名', 'Aliases')}`"
        :aria-checked="row.relation.aliasesEnabled ? 'true' : 'false'"
        @click="$emit('toggle')"
      />
    </template>
  </td>
</template>
