<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { onBeforeRouteUpdate, RouterLink, useRoute } from 'vue-router'
import AliasEditor from '@/components/db/entry/AliasEditor.vue'
import AliasPreview from '@/components/db/entry/AliasPreview.vue'
import RelationsTable from '@/components/db/entry/RelationsTable.vue'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import { isIpcError } from '@/api/ipc'
import { getEntry, listEntryAliases, type EffectiveAlias, type EffectiveEntry } from '@/api/world'
import { useDirtyStore } from '@/stores/dirty'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'

const GENERIC_ERROR = '操作失敗，請再試一次'

const route = useRoute()
const db = useDbStore()
const session = useSessionStore()
const dirty = useDirtyStore()

const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))
const typeId = computed(() => String(route.params.typeId ?? ''))
const entryId = computed(() => String(route.params.entryId ?? ''))
const type = computed(() => db.typeById(typeId.value))

const entry = ref<EffectiveEntry | null>(null)
const aliases = ref<EffectiveAlias[]>([])
const notFound = ref(false)
const loadError = ref<string | null>(null)
const aliasState = ref({ dirty: false, valid: true, saving: false })
const aliasVersion = ref(0)
const editor = ref<{ save: () => Promise<void> } | null>(null)

const primaryName = computed(() => aliases.value.find((a) => a.isPrimary)?.text ?? '')
const canSave = computed(() => aliasState.value.dirty && aliasState.value.valid && !aliasState.value.saving)

async function load() {
  const id = entryId.value
  entry.value = null
  aliases.value = []
  notFound.value = false
  loadError.value = null
  aliasState.value = { dirty: false, valid: true, saving: false }
  try {
    const [found, list] = await Promise.all([getEntry(id), listEntryAliases(id)])
    if (entryId.value !== id) return
    entry.value = found
    aliases.value = list
  } catch (e) {
    if (entryId.value !== id) return
    if (isIpcError(e) && e.code === 'notFound') notFound.value = true
    else loadError.value = GENERIC_ERROR
  }
}

// Same component, new entry: a dirty draft must be saved or discarded first.
onBeforeRouteUpdate((to, from) => {
  if (to.params.entryId === from.params.entryId) return true
  return dirty.confirmDiscard()
})

function onSaved(list: EffectiveAlias[]) {
  aliases.value = list
  aliasVersion.value += 1
}

async function onSave() {
  await editor.value?.save()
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
    <p v-else-if="loadError" role="alert" class="nl-help nl-help--error">{{ loadError }}</p>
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
        :can-save="canSave"
        :saving="aliasState.saving"
        @save="onSave"
      />
      <div class="dr__body">
        <AliasEditor
          :key="entryId"
          ref="editor"
          :entry-id="entryId"
          :aliases="aliases"
          @state="aliasState = $event"
          @saved="onSaved"
        />
        <RelationsTable :entry-id="entryId" @changed="aliasVersion += 1" />
        <AliasPreview :entry-id="entryId" :version="aliasVersion" />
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
