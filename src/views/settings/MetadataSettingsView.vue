<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { projectMetaErrors, type ProjectMeta, type ProjectMetaField } from '@/api/projectMeta'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import { useProjectMetadataStore } from '@/stores/projectMetadata'
import { useToastStore } from '@/stores/toast'
import UiButton from '@/ui/UiButton.vue'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiSelect from '@/ui/UiSelect.vue'
import UiTag from '@/ui/UiTag.vue'

const CUSTOM = 'custom'
const COMMON_LANGUAGES = [
  { code: 'zh-Hant', zh: '繁體中文', en: 'Traditional Chinese' },
  { code: 'zh-Hans', zh: '簡體中文', en: 'Simplified Chinese' },
  { code: 'en', zh: '英文', en: 'English' },
  { code: 'ja', zh: '日文', en: 'Japanese' },
  { code: 'ko', zh: '韓文', en: 'Korean' },
]

const label = useLabel()
const store = useProjectMetadataStore()
const toast = useToastStore()

const draft = ref<ProjectMeta>(copyOf(store.saved))
// Serialized metadata as last loaded or saved. Dirty means the draft differs from it.
const opened = ref(JSON.stringify(draft.value))
const attempted = ref(false)
const saving = ref(false)
const subjectInput = ref('')
const customLanguage = ref(false)

const dirty = computed(() => JSON.stringify(draft.value) !== opened.value)
const errors = computed<Set<ProjectMetaField>>(() =>
  attempted.value ? projectMetaErrors(draft.value) : new Set<ProjectMetaField>(),
)
const languageChoice = computed({
  get: () => (customLanguage.value ? CUSTOM : draft.value.language),
  set: (choice: string) => {
    customLanguage.value = choice === CUSTOM
    if (choice !== CUSTOM) draft.value.language = choice
  },
})
const navTitle = computed(() => label('專案設定', 'Project'))
const title = computed(() => label('專案設定 · 中繼資料', 'Project settings · Metadata'))
const items = computed(() => [
  { id: 'calendar', to: '/settings/project', label: label('曆法', 'Calendar') },
  { id: 'metadata', to: '/settings/project/metadata', label: label('中繼資料', 'Metadata') },
  { id: 'general', to: '/settings/project/general', label: label('一般', 'General') },
])

function copyOf(meta: ProjectMeta): ProjectMeta {
  return { ...meta, subjects: [...meta.subjects] }
}

function isCustomLanguage(code: string): boolean {
  return code !== '' && !COMMON_LANGUAGES.some((option) => option.code === code)
}

function showMeta(meta: ProjectMeta) {
  draft.value = copyOf(meta)
  opened.value = JSON.stringify(meta)
  customLanguage.value = isCustomLanguage(meta.language)
  attempted.value = false
}

function revert() {
  showMeta(JSON.parse(opened.value) as ProjectMeta)
}

function addSubject() {
  const value = subjectInput.value.trim()
  if (value === '') return
  draft.value.subjects.push(value)
  subjectInput.value = ''
}

function removeSubject(index: number) {
  draft.value.subjects.splice(index, 1)
}

// Throws when nothing was saved, so the unsaved-changes flow keeps the draft.
async function commit(): Promise<void> {
  if (projectMetaErrors(draft.value).size > 0) {
    attempted.value = true
    toast.push(label('請先修正標示的欄位', 'Fix the marked fields first'), 'error')
    throw new Error('invalid project metadata')
  }
  saving.value = true
  try {
    showMeta(await store.save(copyOf(draft.value)))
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

const guard = useUnsavedGuard('project:metadata', { save: commit, discard: revert })

watch(dirty, (isDirty) => (isDirty ? guard.markDirty() : guard.markClean()))

onMounted(async () => {
  try {
    showMeta(await store.load())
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

    <UiPanel
      heading-id="metadata-title"
      :title="label('中繼資料', 'Metadata')"
      :subtitle="label('寫入匯出檔案（如 EPUB）的書籍資訊', 'Book information written to exported files such as EPUB')"
    >
      <div class="nl-metadata__grid">
        <UiField :label="label('書名', 'Title')" for="meta-title" :invalid="errors.has('title')">
          <UiInput id="meta-title" v-model="draft.title" type="text" :invalid="errors.has('title')" />
        </UiField>
        <UiField :label="label('作者', 'Author')" for="meta-author" :invalid="errors.has('author')">
          <UiInput id="meta-author" v-model="draft.author" type="text" :invalid="errors.has('author')" />
        </UiField>
        <UiField :label="label('寫作語言', 'Language')" for="meta-language">
          <UiSelect id="meta-language" v-model="languageChoice">
            <option value="">{{ label('未設定', 'Not set') }}</option>
            <option v-for="option in COMMON_LANGUAGES" :key="option.code" :value="option.code">
              {{ option.code }} · {{ label(option.zh, option.en) }}
            </option>
            <option :value="CUSTOM">{{ label('其他代碼', 'Other code') }}</option>
          </UiSelect>
          <UiInput
            v-if="customLanguage"
            id="meta-language-code"
            v-model="draft.language"
            type="text"
            :aria-label="label('語言代碼', 'Language code')"
            :invalid="errors.has('language')"
          />
        </UiField>
        <UiField :label="label('出版者', 'Publisher')" for="meta-publisher" :invalid="errors.has('publisher')">
          <UiInput id="meta-publisher" v-model="draft.publisher" type="text" :invalid="errors.has('publisher')" />
        </UiField>
        <UiField :label="label('系列', 'Series')" for="meta-series" :invalid="errors.has('series')">
          <UiInput id="meta-series" v-model="draft.series" type="text" :invalid="errors.has('series')" />
        </UiField>
        <UiField :label="label('識別碼', 'Identifier')" for="meta-identifier" :invalid="errors.has('identifier')">
          <UiInput id="meta-identifier" v-model="draft.identifier" type="text" :invalid="errors.has('identifier')" />
        </UiField>
        <UiField class="nl-metadata__wide" :label="label('版權聲明', 'Rights')" for="meta-rights" :invalid="errors.has('rights')">
          <UiInput id="meta-rights" v-model="draft.rights" type="text" :invalid="errors.has('rights')" />
        </UiField>

        <UiField class="nl-metadata__wide" :label="label('主題', 'Subjects')" for="meta-subject-input" :invalid="errors.has('subjects')">
          <ul class="nl-metadata__chips" :aria-label="label('主題列表', 'Subject list')">
            <li v-for="(subject, index) in draft.subjects" :key="index">
              <UiTag :remove-label="label(`移除 ${subject}`, `Remove ${subject}`)" @remove="removeSubject(index)">{{ subject }}</UiTag>
            </li>
          </ul>
          <div class="nl-metadata__add">
            <UiInput
              id="meta-subject-input"
              v-model="subjectInput"
              type="text"
              :placeholder="label('輸入後按 Enter 新增', 'Type, then press Enter')"
              :invalid="errors.has('subjects')"
              @keydown.enter.prevent="addSubject"
            />
            <UiButton :disabled="subjectInput.trim() === ''" @click="addSubject">{{ label('新增', 'Add') }}</UiButton>
          </div>
        </UiField>
      </div>
    </UiPanel>
  </SettingsLayout>
</template>

<style scoped>
.nl-metadata__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--cat-space-3); }
.nl-metadata__wide { grid-column: 1 / -1; }
.nl-metadata__chips { display: flex; flex-wrap: wrap; gap: var(--cat-space-2); margin: 0; padding: 0; list-style: none; }
.nl-metadata__chips:empty { display: none; }
.nl-metadata__add { display: flex; gap: var(--cat-space-2); }
</style>
