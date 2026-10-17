<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import AliasEditor from '@/components/db/entry/AliasEditor.vue'
import AliasPreview from '@/components/db/entry/AliasPreview.vue'
import RelationsTable from '@/components/db/entry/RelationsTable.vue'
import { useEntryContext } from '@/components/db/entry/entryContext'
import type { EffectiveAlias } from '@/api/world'
import { useDbStore } from '@/stores/db'

const route = useRoute()
const db = useDbStore()
const ctx = useEntryContext()

const entryId = computed(() => String(route.params.entryId ?? ''))
const entry = computed(() => ctx.entry.value)
const aliasVersion = ref(0)

function onChanged() {
  aliasVersion.value += 1
  void db.refresh().catch(() => undefined)
}

function onAliasesChanged(list: EffectiveAlias[]) {
  ctx.setAliases(list)
  onChanged()
}

onMounted(() => {
  if (db.types.length === 0) void db.loadTypes()
})
</script>

<template>
  <div class="dr">
    <AliasEditor :key="entryId" :entry-id="entryId" :aliases="ctx.aliases.value" @changed="onAliasesChanged" />
    <RelationsTable :entry-id="entryId" :handle="entry.handle" @changed="onChanged" />
    <AliasPreview
      :entry-id="entryId"
      :handle="entry.handle"
      :entry-name="ctx.primaryName.value"
      :version="aliasVersion"
    />
  </div>
</template>

<style scoped>
.dr {
  display: grid;
  align-content: start;
  gap: var(--space-5);
  max-width: 880px;
}
.dr :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
