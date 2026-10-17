<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { onBeforeRouteUpdate, RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import EntryHeader from '@/components/db/entry/EntryHeader.vue'
import type { EntryTab } from '@/components/db/entry/EntryHeader.vue'
import { provideEntryContext, type ProfileBridge } from '@/components/db/entry/entryContext'
import { isIpcError } from '@/api/ipc'
import { getEntry, listEntryAliases, type EffectiveAlias, type EffectiveEntry } from '@/api/world'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useDbStore } from '@/stores/db'
import { useDirtyStore } from '@/stores/dirty'
import { useEntryTabStore } from '@/stores/entryTab'
import { useToastStore } from '@/stores/toast'

const route = useRoute()
const router = useRouter()
const db = useDbStore()
const dirty = useDirtyStore()
const confirm = useConfirmStore()
const toast = useToastStore()
const label = useLabel()

const prefix = computed(() => (route.path.startsWith('/group') ? '/group/db' : '/db'))
const typeId = computed(() => String(route.params.typeId))
const entryId = computed(() => String(route.params.entryId))
const tab = computed<EntryTab>(() => (route.meta.entryTab as EntryTab | undefined) ?? 'profile')
const entryTabs = useEntryTabStore()
watch(tab, (next) => entryTabs.remember(next), { immediate: true })
const entryType = computed(() => db.typeById(typeId.value)?.entryType)
const summary = computed(() => db.summaries.find((s) => s.id === entryId.value))

const loading = ref(true)
const notFound = ref(false)
const entry = ref<EffectiveEntry | null>(null)
const aliases = ref<EffectiveAlias[]>([])
// The entry name leads; the primary alias is only the fallback while the name is empty.
const primaryName = computed(
  () => entry.value?.name || (aliases.value.find((a) => a.isPrimary)?.text ?? ''),
)
const handleConflict = computed(() => summary.value?.handleConflict ?? false)
const current = computed(() => entry.value as EffectiveEntry)

const profile = reactive<ProfileBridge>({ dirty: false, saving: false, save: null, discard: null })

const guard = useUnsavedGuard(`entry:${entryId.value}`, {
  save: async () => {
    if (!(await profile.save?.())) throw new Error('save blocked')
  },
  discard: () => profile.discard?.(),
})

watch(
  () => profile.dirty,
  (isDirty) => (isDirty ? guard.markDirty() : guard.markClean()),
)

provideEntryContext({
  entry: current,
  primaryName,
  handleConflict,
  setEntry: (next) => {
    entry.value = next
  },
  profile,
})

// Any tab switch or entry change asks first when the Profile draft is dirty.
onBeforeRouteUpdate(() => dirty.confirmDiscard())

let seq = 0

async function load() {
  const token = ++seq
  const id = entryId.value
  loading.value = true
  notFound.value = false
  entry.value = null
  aliases.value = []
  try {
    const [found, list] = await Promise.all([getEntry(id), listEntryAliases(id)])
    if (token !== seq) return
    entry.value = found
    aliases.value = list
  } catch (e) {
    if (token !== seq) return
    if (isIpcError(e) && e.code === 'notFound') notFound.value = true
    else toast.pushError(e)
  } finally {
    if (token === seq) loading.value = false
  }
}

// Only entries this file owns; the backend refuses group entries.
async function remove() {
  const name = primaryName.value || current.value.handle || label('條目', 'entry')
  const ok = await confirm.ask({
    title: label('刪除條目', 'Delete entry'),
    text: label(`刪除「${name}」後無法復原，關係、事件與出現紀錄也會一併移除，未儲存的變更會遺失。`, 'Deleting cannot be undone.'),
    confirmLabel: label('刪除', 'Delete'),
    danger: true,
  })
  if (!ok) return
  if (!(await db.removeEntry(entryId.value))) return
  profile.discard?.()
  guard.markClean()
  await router.push(`${prefix.value}/${typeId.value}`)
  toast.push(label(`已刪除條目：${name}`, `Deleted entry: ${name}`), 'success')
}

watch(() => [typeId.value, entryId.value], load, { immediate: true })
</script>

<template>
  <section class="del">
    <p v-if="loading" class="del__status">{{ label('載入中…', 'Loading…') }}</p>
    <div v-else-if="notFound" class="del__status">
      <p>{{ label('找不到此條目。', 'Entry not found.') }}</p>
      <RouterLink :to="`${prefix}/${typeId}`">{{ label('返回類型', 'Back to type') }}</RouterLink>
    </div>
    <template v-else-if="entry">
      <EntryHeader
        :type-id="typeId"
        :entry-id="entryId"
        :entry-name="primaryName"
        :type-name="entryType?.name ?? ''"
        :type-shape="entryType?.shape ?? 'circle'"
        :type-color="entryType?.color ?? ''"
        :source="entry.source"
        :tab="tab"
        :handle="entry.handle"
        :handle-conflict="handleConflict"
        :show-save="tab === 'profile'"
        :can-save="profile.dirty"
        :saving="profile.saving"
        :deletable="tab === 'profile' && entry.source === 'own'"
        @save="profile.save?.()"
        @delete="remove"
      />
      <div class="del__body">
        <RouterView />
      </div>
    </template>
  </section>
</template>

<style scoped>
.del {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}
.del__status {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 48px 16px;
  color: var(--ink-muted);
  font-size: 13px;
}
.del__status a {
  color: var(--accent-text);
}
/* Shared by every entry tab; the header keeps its own 24px inset. */
.del__body {
  flex: 1 1 auto;
  padding: var(--space-4) var(--space-6) var(--space-6);
}
</style>
