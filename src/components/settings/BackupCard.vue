<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RotateCcw } from 'lucide-vue-next'
import { isIpcError } from '@/api/ipc'
import { BACKUP_INTERVALS, getBackupState, restoreBackup, setBackup, type BackupFile, type BackupPatch, type BackupState } from '@/api/backup'
import ItemRow from '@/components/ItemRow.vue'
import ViewBar from '@/components/db/ViewBar.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { stampsOf } from '@/snapshots/stamp'
import { useDateFormatStore } from '@/stores/dateFormat'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { useUndoStore } from '@/stores/undo'

/**
 * The open project's or group's automatic backups: the switch, the interval, and the list of copies, each of which
 * can be restored. Saves at once, apart from the rest of the page. Emits `restored` so the page reloads its form.
 */
const emit = defineEmits<{ restored: [] }>()

const label = useLabel()
const toast = useToastStore()
const confirm = useConfirmStore()
const state = ref<BackupState | null>(null)
const sort = ref<'newest' | 'oldest'>('newest')
const busy = ref(false)

const sortOptions = computed(() => [
  { value: 'newest', label: label('最新的在前', 'Newest first') },
  { value: 'oldest', label: label('最舊的在前', 'Oldest first') },
])
const rows = computed(() => {
  const list = state.value?.backups ?? []
  return sort.value === 'newest' ? list : [...list].reverse()
})

/** Named as snapshots are: `12-23 00:12`, with the seconds where two share a minute. */
const dates = useDateFormatStore()
const stamps = computed(() => stampsOf((state.value?.backups ?? []).map((b) => ({ id: b.name, createdAt: b.createdMs })), dates.format))
function stampOf(file: BackupFile): string {
  return stamps.value.get(file.name) ?? ''
}

/** The row's name: its time, and for the one made before a group change, that too. */
function nameOf(file: BackupFile): string {
  const stamp = stampOf(file)
  return file.kept ? label(`${stamp}（群組變更前）`, `${stamp} (before a group change)`) : stamp
}

function sizeOf(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function intervalLabel(minutes: number): string {
  return label(`每 ${minutes} 分鐘`, `Every ${minutes} min`)
}

async function load() {
  try {
    state.value = await getBackupState()
  } catch (error) {
    toast.pushError(error)
  }
}

async function save(patch: BackupPatch) {
  try {
    state.value = await setBackup(patch)
  } catch (error) {
    toast.pushError(error)
  }
}

async function restore(file: BackupFile) {
  // The page's own form would reload over unsaved edits.
  if (useDirtyStore().isDirty) {
    toast.push(label('有未儲存的變更，請先儲存或捨棄。', 'Save or discard the open changes first.'), 'info')
    return
  }
  const stamp = stampOf(file)
  const ok = await confirm.ask({
    title: label(`還原到 ${stamp} 的備份？`, `Restore the backup from ${stamp}?`),
    text: label('整個檔案的內容會換成這一份，專案所屬的群組也回到備份當時的樣子。目前的內容會先另存成一份備份，之後可以再還原回來；復原紀錄會清空。', 'The whole file takes the content of this backup, and the project’s group goes back to what it was then. The current content is backed up first, so you can go back to it; the undo history is cleared.'),
    confirmLabel: label('還原', 'Restore'),
    danger: false,
  })
  if (!ok) return
  busy.value = true
  try {
    state.value = await restoreBackup(file.name)
    await Promise.all([useSessionStore().hydrate(), useUndoStore().refresh()])
    emit('restored')
    toast.push(label(`已還原到 ${stamp} 的備份`, `Restored the backup from ${stamp}`), 'success')
  } catch (error) {
    if (isIpcError(error) && error.code === 'projectInUse') toast.push(label('這個專案也開在另一個視窗，而這份備份會改變它的群組。請先關閉另一個視窗。', 'This project is open in another window, and this backup changes its group. Close the other window first.'), 'error')
    else toast.pushError(error)
  } finally {
    busy.value = false
  }
}

onMounted(load)
</script>

<template>
  <!-- 20 mirrors `db::backup::KEPT`. -->
  <SettingsCard
    heading-id="backup-title"
    :title="label('備份', 'Backup')"
    :info="label('每隔一段時間，以及關閉檔案時，若內容有變動就留一份資料庫的複本，保留最近 20 份', 'At each interval, and when the file closes, a copy of the database is kept if it changed. The last 20 are kept')"
  >
    <div class="nl-switch">
      <label for="backup-enabled">{{ label('自動備份', 'Automatic backup') }}</label>
      <button
        id="backup-enabled"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="state?.enabled ?? false"
        :disabled="!state"
        @click="save({ enabled: !state?.enabled })"
      />
    </div>

    <div class="nl-field nl-backup__field">
      <label class="nl-label" for="backup-interval">{{ label('備份間隔', 'Interval') }}</label>
      <select
        id="backup-interval"
        class="nl-input"
        :value="state?.intervalMinutes"
        :disabled="!state"
        @change="save({ intervalMinutes: Number(($event.target as HTMLSelectElement).value) })"
      >
        <option v-for="minutes in BACKUP_INTERVALS" :key="minutes" :value="minutes">{{ intervalLabel(minutes) }}</option>
      </select>
    </div>

    <p class="nl-help">{{ label('圖片（assets 資料夾）不在備份裡。', 'Pictures (the assets folder) are not backed up.') }}</p>

    <div class="nl-backup__list">
      <ViewBar compact :sort-options="sortOptions" :sort="sort" @update:sort="sort = $event as 'newest' | 'oldest'" />
      <p v-if="rows.length === 0" class="nl-help">{{ label('還沒有備份', 'No backups yet') }}</p>
      <ul v-else class="nl-backup__rows" :aria-label="label('備份清單', 'Backups')">
        <li v-for="file in rows" :key="file.name">
          <ItemRow :name="nameOf(file)" :end="sizeOf(file.size)">
            <template #trailing>
              <button
                type="button"
                class="nl-btn nl-btn--ghost nl-btn--xs"
                :aria-label="label(`還原到 ${stampOf(file)} 的備份`, `Restore the backup from ${stampOf(file)}`)"
                :disabled="busy"
                @click="restore(file)"
              ><RotateCcw :size="14" aria-hidden="true" />{{ label('還原', 'Restore') }}</button>
            </template>
          </ItemRow>
        </li>
      </ul>
    </div>
  </SettingsCard>
</template>

<style scoped>
.nl-backup__field { display: flex; flex-direction: column; gap: 4px; }
.nl-backup__list { display: flex; flex-direction: column; gap: var(--space-2); }
.nl-backup__rows { display: grid; gap: 2px; max-height: 320px; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
</style>
