<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { BACKUP_INTERVALS, PROJECT_GENERAL_EMPTY, projectGeneralErrors, type ProjectGeneral, type ProjectGeneralField } from '@/api/projectGeneral'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import { useProjectGeneralStore } from '@/stores/projectGeneral'
import { useToastStore } from '@/stores/toast'
import UiButton from '@/ui/UiButton.vue'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiSelect from '@/ui/UiSelect.vue'
import UiStack from '@/ui/UiStack.vue'
import UiSwitchRow from '@/ui/UiSwitchRow.vue'
import UiTextarea from '@/ui/UiTextarea.vue'

const label = useLabel()
const store = useProjectGeneralStore()
const toast = useToastStore()

const draft = ref<ProjectGeneral>({ ...PROJECT_GENERAL_EMPTY })
// Serialized settings as last loaded or saved. Dirty means the draft differs from it.
const opened = ref(JSON.stringify(draft.value))
const attempted = ref(false)
const saving = ref(false)

const dirty = computed(() => JSON.stringify(draft.value) !== opened.value)
const errors = computed<Set<ProjectGeneralField>>(() =>
  attempted.value ? projectGeneralErrors(draft.value) : new Set<ProjectGeneralField>(),
)
const navTitle = computed(() => label('專案設定', 'Project'))
const title = computed(() => label('專案設定 · 一般', 'Project settings · General'))
const items = computed(() => [
  { id: 'calendar', to: '/settings/project', label: label('曆法', 'Calendar') },
  { id: 'metadata', to: '/settings/project/metadata', label: label('中繼資料', 'Metadata') },
  { id: 'general', to: '/settings/project/general', label: label('一般', 'General') },
])

function copyOf(settings: ProjectGeneral): ProjectGeneral {
  return { ...settings }
}

function showGeneral(settings: ProjectGeneral) {
  draft.value = copyOf(settings)
  opened.value = JSON.stringify(settings)
  attempted.value = false
}

function revert() {
  showGeneral(JSON.parse(opened.value) as ProjectGeneral)
}

function toggleBackup() {
  draft.value.backupEnabled = !draft.value.backupEnabled
}

function intervalLabel(minutes: number): string {
  return label(`每 ${minutes} 分鐘`, `Every ${minutes} min`)
}

// Throws when nothing was saved, so the unsaved-changes flow keeps the draft.
async function commit(): Promise<void> {
  if (projectGeneralErrors(draft.value).size > 0) {
    attempted.value = true
    toast.push(label('請先修正標示的欄位', 'Fix the marked fields first'), 'error')
    throw new Error('invalid project general settings')
  }
  saving.value = true
  try {
    showGeneral(await store.save(copyOf(draft.value)))
  } catch (error) {
    toast.pushError(error)
    throw error
  } finally {
    saving.value = false
  }
}

async function save() {
  try {
    await commit()
  } catch {
    /* the toast already explains the failure */
  }
}

const guard = useUnsavedGuard('project:general', { save: commit, discard: revert })

watch(dirty, (isDirty) => (isDirty ? guard.markDirty() : guard.markClean()))

onMounted(async () => {
  try {
    showGeneral(await store.load())
  } catch (error) {
    toast.pushError(error)
  }
})
</script>

<template>
  <SettingsLayout :nav-title="navTitle" :title="title" :items="items">
    <template #actions>
      <UiButton :disabled="!dirty || saving" @click="revert">{{ label('還原', 'Revert') }}</UiButton>
      <UiButton variant="primary" :disabled="!dirty || saving" @click="save">
        {{ saving ? label('儲存中…', 'Saving…') : label('儲存', 'Save') }}
      </UiButton>
    </template>

    <UiStack narrow>
      <UiPanel
        heading-id="general-title"
        :title="label('一般', 'General')"
        :subtitle="label('專案名稱與備註；僅在 Novelink 內使用', 'Project name and notes. Used only inside Novelink')"
      >
        <UiStack>
          <UiField :label="label('專案名稱', 'Name')" for="general-name" :invalid="errors.has('name')">
            <UiInput id="general-name" v-model="draft.name" type="text" :invalid="errors.has('name')" />
          </UiField>
          <UiField :label="label('專案備註', 'Notes')" for="general-notes" :invalid="errors.has('notes')">
            <UiTextarea id="general-notes" v-model="draft.notes" rows="4" :invalid="errors.has('notes')" />
          </UiField>
        </UiStack>
      </UiPanel>

      <UiPanel
        heading-id="general-backup-title"
        :title="label('備份', 'Backup')"
        :subtitle="label('自動備份與間隔', 'Automatic backup and interval')"
      >
        <UiStack>
          <p class="nl-general-settings__note">{{ label('備份功能尚未啟用', 'Backup is not active yet') }}</p>
          <UiSwitchRow
            id="general-backup-enabled"
            :label="label('自動備份', 'Automatic backup')"
            :model-value="draft.backupEnabled"
            @update:model-value="toggleBackup"
          />
          <UiField :label="label('備份間隔', 'Interval')" for="general-backup-interval" :invalid="errors.has('backupIntervalMinutes')">
            <UiSelect
              id="general-backup-interval"
              :model-value="String(draft.backupIntervalMinutes)"
              :invalid="errors.has('backupIntervalMinutes')"
              @update:model-value="draft.backupIntervalMinutes = Number($event)"
            >
              <option v-for="minutes in BACKUP_INTERVALS" :key="minutes" :value="minutes">
                {{ intervalLabel(minutes) }}
              </option>
            </UiSelect>
          </UiField>
        </UiStack>
      </UiPanel>
    </UiStack>
  </SettingsLayout>
</template>

<style scoped>
.nl-general-settings__note { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
</style>
