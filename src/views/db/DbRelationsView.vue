<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import AliasEditor from '@/components/db/entry/AliasEditor.vue'
import AliasPreview from '@/components/db/entry/AliasPreview.vue'
import HandleField from '@/components/db/entry/HandleField.vue'
import RelationsTable from '@/components/db/entry/RelationsTable.vue'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import { isIpcError } from '@/api/ipc'
import { getEntry, listEntryAliases, type EffectiveAlias, type EffectiveEntry } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

const GENERIC_ERROR = '操作失敗，請再試一次'

const route = useRoute()
const db = useDbStore()
const session = useSessionStore()
const toast = useToastStore()

const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))
const typeId = computed(() => String(route.params.typeId ?? ''))
const entryId = computed(() => String(route.params.entryId ?? ''))
const type = computed(() => db.typeById(typeId.value))

const entry = ref<EffectiveEntry | null>(null)
const aliases = ref<EffectiveAlias[]>([])
const notFound = ref(false)
const aliasVersion = ref(0)

const primaryName = computed(() => aliases.value.find((a) => a.isPrimary)?.text ?? '')
const handleConflict = computed(() => db.summaries.find((s) => s.id === entryId.value)?.handleConflict ?? false)

async function load() {
  const id = entryId.value
  entry.value = null
  aliases.value = []
  notFound.value = false
  try {
    const [found, list] = await Promise.all([getEntry(id), listEntryAliases(id)])
    if (entryId.value !== id) return
    entry.value = found
    aliases.value = list
  } catch (e) {
    if (entryId.value !== id) return
    if (isIpcError(e) && e.code === 'notFound') notFound.value = true
    else toast.pushError(e, GENERIC_ERROR)
  }
}

function onChanged() {
  aliasVersion.value += 1
  void db.refresh().catch(() => undefined)
}

function onAliasesChanged(list: EffectiveAlias[]) {
  aliases.value = list
  onChanged()
}

function onHandleChanged(next: EffectiveEntry) {
  entry.value = next
  onChanged()
}

watch(entryId, load, { immediate: true })

onMounted(() => {
  if (db.types.length === 0) void db.loadTypes()
})
</script>

<template>
  <div class="dr">
    <div v-if="notFound" class="dr__state">
      <p>找不到這個條目 Entry not found</p>
      <RouterLink :to="`${prefix}/${typeId}`">回到類型 Back to type</RouterLink>
    </div>
    <template v-else-if="entry">
      <EntryHeader
        :type-id="typeId"
        :entry-id="entryId"
        :entry-name="primaryName"
        :type-name="type?.entryType.name ?? ''"
        :type-shape="type?.entryType.shape ?? 'circle'"
        :type-color="type?.entryType.color ?? ''"
        :source="entry.source"
        tab="relations"
        :handle="entry.handle"
        :handle-conflict="handleConflict"
        :show-save="false"
      />
      <div class="dr__body">
        <HandleField
          :key="entryId"
          :entry-id="entryId"
          :handle="entry.handle"
          :handle-conflict="handleConflict"
          :readonly="entry.source === 'group'"
          @changed="onHandleChanged"
        />
        <AliasEditor :key="entryId" :entry-id="entryId" :aliases="aliases" @changed="onAliasesChanged" />
        <RelationsTable :entry-id="entryId" @changed="onChanged" />
        <AliasPreview
          :entry-id="entryId"
          :handle="entry.handle"
          :entry-name="primaryName"
          :version="aliasVersion"
        />
      </div>
    </template>
  </div>
</template>

<style scoped>
.dr {
  display: grid;
  align-content: start;
  gap: var(--space-4);
  min-height: 100%;
  padding: var(--space-5);
}
.dr :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.dr__state {
  display: grid;
  gap: var(--space-2);
  justify-items: start;
  color: var(--ink);
}
.dr__state a {
  color: var(--accent-text);
}
.dr__body {
  display: grid;
  gap: var(--space-5);
  max-width: 880px;
}
</style>
