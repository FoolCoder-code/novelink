<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { projectMetaErrors, type ProjectMeta, type ProjectMetaField } from '@/api/projectMeta'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useUnsavedGuard } from '@/composables/useUnsavedGuard'
import { useLabel } from '@/i18n/label'
import { useProjectMetadataStore } from '@/stores/projectMetadata'
import { useToastStore } from '@/stores/toast'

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
      <button type="button" class="nl-btn nl-btn--secondary" :disabled="!dirty || saving" @click="revert">
        {{ label('還原', 'Revert') }}
      </button>
      <button type="button" class="nl-btn nl-btn--primary" :disabled="!dirty || saving" @click="save">
        {{ saving ? label('儲存中…', 'Saving…') : label('儲存', 'Save') }}
      </button>
    </template>

    <SettingsCard
      heading-id="metadata-title"
      :title="label('中繼資料', 'Metadata')"
      :subtitle="label('寫入匯出檔案（如 EPUB）的書籍資訊', 'Book information written to exported files such as EPUB')"
    >
      <div class="nl-metadata__grid">
        <div class="nl-field nl-metadata__field">
          <label class="nl-label" for="meta-title">{{ label('書名', 'Title') }}</label>
          <input id="meta-title" v-model="draft.title" class="nl-input" type="text" :aria-invalid="errors.has('title')" />
        </div>

        <div class="nl-field nl-metadata__field">
          <label class="nl-label" for="meta-author">{{ label('作者', 'Author') }}</label>
          <input id="meta-author" v-model="draft.author" class="nl-input" type="text" :aria-invalid="errors.has('author')" />
        </div>

        <div class="nl-field nl-metadata__field">
          <label class="nl-label" for="meta-language">{{ label('寫作語言', 'Language') }}</label>
          <select id="meta-language" v-model="languageChoice" class="nl-input">
            <option value="">{{ label('未設定', 'Not set') }}</option>
            <option v-for="option in COMMON_LANGUAGES" :key="option.code" :value="option.code">
              {{ option.code }} · {{ label(option.zh, option.en) }}
            </option>
            <option :value="CUSTOM">{{ label('其他代碼', 'Other code') }}</option>
          </select>
          <input
            v-if="customLanguage"
            id="meta-language-code"
            v-model="draft.language"
            class="nl-input"
            type="text"
            :aria-label="label('語言代碼', 'Language code')"
            :aria-invalid="errors.has('language')"
          />
        </div>

        <div class="nl-field nl-metadata__field">
          <label class="nl-label" for="meta-publisher">{{ label('出版者', 'Publisher') }}</label>
          <input id="meta-publisher" v-model="draft.publisher" class="nl-input" type="text" :aria-invalid="errors.has('publisher')" />
        </div>

        <div class="nl-field nl-metadata__field">
          <label class="nl-label" for="meta-series">{{ label('系列', 'Series') }}</label>
          <input id="meta-series" v-model="draft.series" class="nl-input" type="text" :aria-invalid="errors.has('series')" />
        </div>

        <div class="nl-field nl-metadata__field">
          <label class="nl-label" for="meta-identifier">{{ label('識別碼', 'Identifier') }}</label>
          <input id="meta-identifier" v-model="draft.identifier" class="nl-input" type="text" :aria-invalid="errors.has('identifier')" />
        </div>

        <div class="nl-field nl-metadata__field nl-metadata__wide">
          <label class="nl-label" for="meta-rights">{{ label('版權聲明', 'Rights') }}</label>
          <input id="meta-rights" v-model="draft.rights" class="nl-input" type="text" :aria-invalid="errors.has('rights')" />
        </div>

        <div class="nl-field nl-metadata__field nl-metadata__wide">
          <label class="nl-label" for="meta-subject-input">{{ label('主題', 'Subjects') }}</label>
          <ul
            class="nl-metadata__chips"
            :class="{ 'nl-metadata__chips--invalid': errors.has('subjects') }"
            :aria-label="label('主題列表', 'Subject list')"
          >
            <li v-for="(subject, index) in draft.subjects" :key="index" class="nl-tag">
              {{ subject }}
              <button
                type="button"
                class="nl-metadata__remove"
                :aria-label="label(`移除 ${subject}`, `Remove ${subject}`)"
                @click="removeSubject(index)"
              >
                ×
              </button>
            </li>
          </ul>
          <div class="nl-metadata__add">
            <input
              id="meta-subject-input"
              v-model="subjectInput"
              class="nl-input"
              type="text"
              :placeholder="label('輸入後按 Enter 新增', 'Type, then press Enter')"
              :aria-invalid="errors.has('subjects')"
              @keydown.enter.prevent="addSubject"
            />
            <button type="button" class="nl-btn nl-btn--secondary nl-btn--sm" :disabled="subjectInput.trim() === ''" @click="addSubject">
              {{ label('新增', 'Add') }}
            </button>
          </div>
        </div>
      </div>
    </SettingsCard>
  </SettingsLayout>
</template>

<style scoped>
.nl-metadata__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.nl-metadata__field {
  width: auto;
  min-width: 0;
}

.nl-metadata__wide {
  grid-column: 1 / -1;
}

.nl-metadata .nl-input[aria-invalid='true'],
.nl-metadata__chips--invalid {
  border-color: var(--danger);
}

.nl-metadata__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-height: var(--control-md);
  margin: 0;
  padding: 4px 6px;
  list-style: none;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-3);
}

.nl-metadata__remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-muted);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.nl-metadata__remove:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.nl-metadata__add {
  display: flex;
  gap: 8px;
}

.nl-metadata__add .nl-input {
  flex: 1;
  min-width: 0;
}

@media (max-width: 640px) {
  .nl-metadata__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
