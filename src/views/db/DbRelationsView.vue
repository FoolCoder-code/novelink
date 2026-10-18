<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import RelationsTable from '@/components/db/entry/RelationsTable.vue'
import { useEntryContext } from '@/components/db/entry/entryContext'
import { useDbStore } from '@/stores/db'

const route = useRoute()
const db = useDbStore()
const ctx = useEntryContext()

const entryId = computed(() => String(route.params.entryId ?? ''))
const entry = computed(() => ctx.entry.value)

function onChanged() {
  void db.refresh().catch(() => undefined)
}

onMounted(() => {
  if (db.types.length === 0) void db.loadTypes()
})
</script>

<template>
  <div class="dr">
    <RelationsTable :entry-id="entryId" :handle="entry.handle" :inheritable="entry.source === 'group'" @changed="onChanged" />
  </div>
</template>

<style scoped>
.dr {
  display: grid;
  align-content: start;
  gap: var(--space-5);
  width: 100%;
}
.dr :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
