<script setup lang="ts">
import { projectSettingsNav } from './projectSettingsNav'
import { computed, onMounted, ref, watch } from 'vue'
import { BACKUP_INTERVALS, PROJECT_GENERAL_EMPTY, projectGeneralErrors, type ProjectGeneral, type ProjectGeneralField } from '@/api/projectGeneral'
import InfoTip from '@/components/InfoTip.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useLabel } from '@/i18n/label'
import { useProjectGeneralStore } from '@/stores/projectGeneral'
import { useToastStore } from '@/stores/toast'

const label = useLabel()
const { simple } = useInterfaceLevel()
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
const items = computed(() => projectSettingsNav(label))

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
  <SettingsLayout :nav-title="navTitle" :title="title" :items="items" current="general">
    <template #actions>
      <button type="button" class="nl-btn nl-btn--secondary" :disabled="!dirty || saving" @click="revert">
        {{ label('還原', 'Revert') }}
      </button>
      <button type="button" class="nl-btn nl-btn--primary" :disabled="!dirty || saving" @click="save">
        {{ saving ? label('儲存中…', 'Saving…') : label('儲存', 'Save') }}
      </button>
    </template>

    <div class="nl-general-settings">
      <SettingsCard
        heading-id="general-title"
        :title="label('一般', 'General')"
        :info="label('專案名稱與備註；僅在 Novelink 內使用', 'Project name and notes. Used only inside Novelink')"
      >
        <div class="nl-field">
          <label class="nl-label" for="general-name">{{ label('專案名稱', 'Name') }}</label>
          <input
            id="general-name"
            v-model="draft.name"
            class="nl-input"
            type="text"
            :aria-invalid="errors.has('name')"
          />
        </div>

        <div class="nl-field nl-general-settings__wide">
          <label class="nl-label" for="general-notes">{{ label('專案備註', 'Notes') }}</label>
          <textarea
            id="general-notes"
            v-model="draft.notes"
            class="nl-input nl-general-settings__notes"
            rows="4"
            :aria-invalid="errors.has('notes')"
          />
        </div>
      </SettingsCard>

      <SettingsCard heading-id="general-writing-title" :title="label('寫作層級', 'Writing levels')">
        <div class="nl-switch">
          <label for="general-use-scenes">{{ label('在章之下使用場景', 'Use scenes inside chapters') }}</label>
          <InfoTip
            :text="label('關閉後，寫作頁只有卷與章，直接在章裡寫。已經有多個場景的章，場景會照舊列出', 'Off: the writing page has volumes and chapters only, and you write in the chapter. A chapter that already has several scenes still lists them')"
          />
          <button id="general-use-scenes" type="button" role="switch" class="nl-switch__track" :aria-checked="draft.useScenes" @click="draft.useScenes = !draft.useScenes" />
        </div>
        <p v-if="simple" class="nl-help">{{ label('目前的介面程度一律只用卷與章。', 'The interface level in use shows volumes and chapters only.') }}</p>
      </SettingsCard>

      <SettingsCard
        heading-id="general-backup-title"
        :title="label('備份', 'Backup')"
        not-active
      >
        <div class="nl-switch">
          <label for="general-backup-enabled">
            {{ label('自動備份', 'Automatic backup') }}
          </label>
          <button
            id="general-backup-enabled"
            type="button"
            role="switch"
            class="nl-switch__track"
            :aria-checked="draft.backupEnabled"
            @click="toggleBackup"
          />
        </div>

        <div class="nl-field">
          <label class="nl-label" for="general-backup-interval">{{ label('備份間隔', 'Interval') }}</label>
          <select
            id="general-backup-interval"
            v-model.number="draft.backupIntervalMinutes"
            class="nl-input"
            :aria-invalid="errors.has('backupIntervalMinutes')"
          >
            <option v-for="minutes in BACKUP_INTERVALS" :key="minutes" :value="minutes">
              {{ intervalLabel(minutes) }}
            </option>
          </select>
        </div>
      </SettingsCard>
    </div>
  </SettingsLayout>
</template>

<style scoped>
.nl-general-settings {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.nl-general-settings .nl-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.nl-general-settings .nl-input[aria-invalid='true'] {
  border-color: var(--danger);
}

.nl-general-settings .nl-general-settings__wide {
  width: auto;
}

.nl-general-settings__notes {
  height: auto;
  min-height: 96px;
  padding: 8px 10px;
  resize: vertical;
  font-family: inherit;
  line-height: 22px;
}

</style>
