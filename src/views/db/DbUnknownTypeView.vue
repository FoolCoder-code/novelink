<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import type { MissingTypeEntry } from '@/api/world'
import { useEntryMenu } from '@/composables/useEntryMenu'
import { useLabel } from '@/i18n/label'
import { useSessionStore } from '@/stores/session'
import { useTypeHealthStore } from '@/stores/typeHealth'
import UiButton from '@/ui/UiButton.vue'

const label = useLabel()
const session = useSessionStore()
const health = useTypeHealthStore()
const entryMenu = useEntryMenu()
const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))
const rows = computed(() => health.health.missingTypeEntries)

onMounted(() => void health.refresh())

// Uses the entry menu's remove, so the confirm step and the entry removal match every other entry.
async function remove(entry: MissingTypeEntry) {
  await entryMenu.remove({ id: entry.entryId, typeId: entry.typeId, handle: '', name: entry.name, source: 'own' })
  await health.refresh()
}
</script>

<template>
  <section class="cat-root dut">
    <header class="dut__head">
      <h1 class="dut__title">{{ label('未知類型', 'Unknown type') }}</h1>
      <p class="dut__help">
        {{ label(`${health.health.total} 個條目的類型已不存在。`, `${health.health.total} entries use a type that no longer exists.`) }}
      </p>
    </header>
    <ul v-if="rows.length > 0" class="dut__list">
      <li v-for="entry in rows" :key="entry.entryId" class="dut__row">
        <RouterLink :to="`${prefix}/${entry.typeId}/${entry.entryId}`" class="dut__link">
          {{ entry.name || label('未命名', 'Untitled') }}
        </RouterLink>
        <UiButton
          class="dut__danger"
          :aria-label="label(`刪除 ${entry.name || '未命名'}`, `Delete ${entry.name || 'untitled'}`)"
          @click="remove(entry)"
        >
          {{ label('刪除', 'Delete') }}
        </UiButton>
      </li>
    </ul>
    <p v-if="health.health.total > rows.length" class="dut__help">
      {{ label(`僅列出前 ${rows.length} 個。`, `Showing the first ${rows.length}.`) }}
    </p>
    <p v-else-if="rows.length === 0" class="dut__help">{{ label('沒有需要處理的條目。', 'No entries to fix.') }}</p>
  </section>
</template>

<style scoped>
.dut { display: grid; gap: var(--cat-space-3); padding: var(--cat-space-5); }
.dut__title { margin: 0; font: 700 var(--cat-text-lg) / 1.3 var(--cat-font-sans); }
.dut__help { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.dut__list { display: grid; gap: var(--cat-space-2); margin: 0; padding: 0; list-style: none; }
.dut__row { display: flex; align-items: center; justify-content: space-between; gap: var(--cat-space-3); padding-bottom: var(--cat-space-2); border-bottom: 1px solid var(--cat-line); }
.dut__link { color: var(--cat-ink); }
.dut__danger { color: var(--cat-danger); }
</style>
