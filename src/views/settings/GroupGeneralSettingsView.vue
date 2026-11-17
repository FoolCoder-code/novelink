<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { groupSettingsErrors, type GroupFieldName, type GroupFields, type GroupSettings } from '@/api/groupSettings'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import { useGroupSettingsStore } from '@/stores/groupSettings'
import { useToastStore } from '@/stores/toast'
import { groupSettingsNav } from './groupSettingsNav'
import UiButton from '@/ui/UiButton.vue'
import UiField from '@/ui/UiField.vue'
import UiGrid from '@/ui/UiGrid.vue'
import UiInput from '@/ui/UiInput.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiSelect from '@/ui/UiSelect.vue'
import UiStack from '@/ui/UiStack.vue'
import UiTextarea from '@/ui/UiTextarea.vue'

const label = useLabel()
const store = useGroupSettingsStore()
const toast = useToastStore()

const draft = ref<GroupFields>(fieldsOf(store.saved))
// Serialized fields as last loaded or saved. Dirty means the draft differs from it.
const opened = ref(JSON.stringify(draft.value))
const attempted = ref(false)
const saving = ref(false)

const dirty = computed(() => JSON.stringify(draft.value) !== opened.value)
const errors = computed<Set<GroupFieldName>>(() =>
  attempted.value ? groupSettingsErrors(draft.value) : new Set<GroupFieldName>(),
)
const navTitle = computed(() => label('群組設定', 'Group'))
const title = computed(() => {
  const name = store.saved.name
  return name ? label(`群組設定 · ${name}`, `Group settings · ${name}`) : label('群組設定', 'Group settings')
})
const items = computed(() => groupSettingsNav(label))
const scopeOptions = computed(() => ({
  entry: [
    { value: 'project', text: label('僅此專案（本機條目）', 'This project only (local entries)') },
    { value: 'group', text: label('群組（群組條目）', 'Group (group entries)') },
  ],
  event: [
    { value: 'project', text: label('僅此專案（本機事件）', 'This project only (local events)') },
    { value: 'group', text: label('群組（群組事件）', 'Group (group events)') },
  ],
}))

function fieldsOf(settings: GroupSettings): GroupFields {
  return {
    name: settings.name,
    description: settings.description,
    defaultEntryScope: settings.defaultEntryScope,
    defaultEventScope: settings.defaultEventScope,
  }
}

function showFields(fields: GroupFields) {
  draft.value = { ...fields }
  opened.value = JSON.stringify(draft.value)
  attempted.value = false
}

function revert() {
  showFields(JSON.parse(opened.value) as GroupFields)
}

// Throws when nothing was saved, so the unsaved-changes flow keeps the draft.
async function commit(): Promise<void> {
  if (groupSettingsErrors(draft.value).size > 0) {
    attempted.value = true
    toast.push(label('請先修正標示的欄位', 'Fix the marked fields first'), 'error')
    throw new Error('invalid group settings')
  }
  saving.value = true
  try {
    showFields(fieldsOf(await store.save({ ...draft.value, name: draft.value.name.trim() })))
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

const guard = useUnsavedGuard('group:general', { save: commit, discard: revert })

watch(dirty, (isDirty) => (isDirty ? guard.markDirty() : guard.markClean()))

onMounted(async () => {
  try {
    showFields(fieldsOf(await store.load()))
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

    <UiGrid>
      <UiPanel
        heading-id="group-general-title"
        :title="label('群組', 'Group')"
        :subtitle="label('名稱與簡介；群組擁有自己的設定庫與時間軸', 'Name and description. The group owns its own DB and timeline')"
      >
        <UiStack>
          <UiField :label="label('群組名稱', 'Group name')" for="group-name" :invalid="errors.has('name')">
            <UiInput id="group-name" v-model="draft.name" type="text" required :invalid="errors.has('name')" />
          </UiField>
          <UiField :label="label('簡介', 'Description')" for="group-description" :invalid="errors.has('description')">
            <UiTextarea id="group-description" v-model="draft.description" rows="4" :invalid="errors.has('description')" />
          </UiField>
        </UiStack>
      </UiPanel>

      <UiPanel
        heading-id="group-sharing-title"
        :title="label('共用規則', 'Shared rules')"
        :subtitle="label('專案新增條目與事件時的預設範圍', 'Default scope when a member project creates an entry or an event')"
      >
        <UiStack>
          <UiField :label="label('專案新增條目時預設', 'Default for new entries')" for="group-entry-scope">
            <UiSelect id="group-entry-scope" v-model="draft.defaultEntryScope">
              <option v-for="option in scopeOptions.entry" :key="option.value" :value="option.value">
                {{ option.text }}
              </option>
            </UiSelect>
          </UiField>
          <UiField :label="label('專案新增事件時預設', 'Default for new events')" for="group-event-scope">
            <UiSelect id="group-event-scope" v-model="draft.defaultEventScope">
              <option v-for="option in scopeOptions.event" :key="option.value" :value="option.value">
                {{ option.text }}
              </option>
            </UiSelect>
          </UiField>
          <p class="nl-group-general__note">{{ label('尚未套用於新增流程', 'Not applied to creation yet') }}</p>
        </UiStack>
      </UiPanel>
    </UiGrid>
  </SettingsLayout>
</template>

<style scoped>
.nl-group-general__note { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
</style>
