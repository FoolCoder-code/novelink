<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { pickFolder } from '@/api/dialog'
import { isIpcError } from '@/api/ipc'
import type { ProjectTemplate } from '@/api/session'
import { useLabel } from '@/i18n/label'
import { useRegistryStore } from '@/stores/registry'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { folderName } from '@/utils/folderName'
import UiButton from '@/ui/UiButton.vue'
import UiChoice from '@/ui/UiChoice.vue'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiPage from '@/ui/UiPage.vue'
import UiSelect from '@/ui/UiSelect.vue'

type Kind = 'project' | 'group'

const label = useLabel()
const KINDS = computed<{ value: Kind; label: string }[]>(() => [
  { value: 'project', label: label('專案', 'Project') },
  { value: 'group', label: label('群組', 'Group') },
])

type Bilingual = { zh: string; en: string }
type TemplateCard = { value: ProjectTemplate; name: Bilingual; desc: Bilingual }

const TEMPLATES: TemplateCard[] = [
  { value: 'blank', name: { zh: '空白', en: 'Blank' }, desc: { zh: '只有一個場景', en: 'One scene' } },
  {
    value: 'novel',
    name: { zh: '長篇小說', en: 'Novel' },
    desc: { zh: '卷／章／場景', en: 'Volumes / chapters / scenes' },
  },
  { value: 'short', name: { zh: '短篇', en: 'Short story' }, desc: { zh: '單一文件', en: 'One document' } },
]

function templateName(t: TemplateCard): string {
  return label(t.name.zh, t.name.en)
}

function templateDesc(t: TemplateCard): string {
  return label(t.desc.zh, t.desc.en)
}

function pathExistsMessage(): string {
  return label('這個位置已有 Novelink 資料庫，請換一個名稱或位置', 'A Novelink database already exists here. Choose another name or location.')
}

const session = useSessionStore()
const settings = useSettingsStore()
const toast = useToastStore()
const registry = useRegistryStore()
const router = useRouter()
const kind = ref<Kind>('project')
const name = ref('')
const location = ref('')
// Once the user edits or browses the location, switching kind keeps their value.
const locationTouched = ref(false)
const groupId = ref('')
const template = ref<ProjectTemplate>('blank')
const attempted = ref(false)
const submitting = ref(false)

const isGroup = computed(() => kind.value === 'group')
const title = computed(() => (isGroup.value ? label('新增群組', 'New group') : label('新增專案', 'New project')))
const primaryLabel = computed(() => (isGroup.value ? label('建立群組', 'Create') : label('建立專案', 'Create')))
const groupOptions = computed(() => registry.groups.filter((g) => !g.missing))
const folder = computed(() => folderName(name.value))
const nameInvalid = computed(() => attempted.value && folder.value === '')
const locationInvalid = computed(() => attempted.value && location.value === '')
const finalPath = computed(() =>
  folder.value && location.value ? `${location.value.replace(/[\\/]+$/, '')}/${folder.value}` : location.value,
)

function focusField(id: string) {
  document.getElementById(id)?.focus()
}

async function activate() {
  kind.value = 'project'
  name.value = ''
  groupId.value = ''
  template.value = 'blank'
  location.value = ''
  locationTouched.value = false
  attempted.value = false
  submitting.value = false
  focusField('np-name')
  await loadDefaultLocation()
}

async function loadDefaultLocation() {
  await settings.loadDefaultPaths()
  if (!locationTouched.value) location.value = settings.effectiveFolder(kind.value)
}

watch(kind, (next) => {
  if (!locationTouched.value) location.value = settings.effectiveFolder(next)
})

async function browse() {
  const picked = await pickFolder(label('選擇位置', 'Choose location'))
  if (!picked) return
  location.value = picked
  locationTouched.value = true
}

function firstProblem(): { message: string; focus: () => void } | null {
  if (folder.value === '') return { message: label('請輸入名稱', 'Enter a name'), focus: () => focusField('np-name') }
  if (location.value === '') return { message: label('請選擇位置', 'Choose a location'), focus: () => focusField('np-location') }
  return null
}

async function submit() {
  if (submitting.value) return
  attempted.value = true
  const problem = firstProblem()
  if (problem) {
    toast.push(problem.message)
    problem.focus()
    return
  }
  submitting.value = true
  const projectName = name.value.trim()
  try {
    const done = isGroup.value
      ? await session.createGroup(finalPath.value, projectName, false)
      : await session.createProject(
          finalPath.value,
          projectName,
          groupOptions.value.find((g) => g.id === groupId.value)?.path ?? null,
          template.value,
          false,
        )
    if (!done) return
    toast.push(
      isGroup.value
        ? label(`已建立群組「${projectName}」`, `Created group "${projectName}"`)
        : label(`已建立專案「${projectName}」`, `Created project "${projectName}"`),
      'success',
    )
    await router.push('/projects')
  } catch (e) {
    if (isIpcError(e) && e.code === 'pathExists') toast.push(pathExistsMessage())
    else toast.pushError(e, label('建立失敗', 'Create failed'))
  } finally {
    submitting.value = false
  }
}

function goBack() {
  void router.push('/projects')
}

onMounted(() => {
  void registry.load()
  void activate()
})
</script>

<template>
  <UiPage :title="title">
    <form class="np" novalidate @submit.prevent="submit">
      <UiChoice
        :model-value="kind"
        :options="KINDS"
        :label="label('類型', 'Kind')"
        @update:model-value="kind = $event as Kind"
      />

      <UiField :label="isGroup ? label('群組名稱', 'Name') : label('專案名稱', 'Name')" for="np-name" :invalid="nameInvalid">
        <UiInput id="np-name" v-model="name" type="text" autocomplete="off" :invalid="nameInvalid" />
      </UiField>

      <UiField :label="label('位置', 'Location')" for="np-location" :invalid="locationInvalid">
        <div class="np__row">
          <UiInput
            id="np-location"
            class="np__mono"
            type="text"
            readonly
            :aria-label="label('位置（最終路徑）', 'Location (final path)')"
            :model-value="finalPath"
            :invalid="locationInvalid"
          />
          <UiButton class="np-browse" @click="browse">{{ label('瀏覽', 'Browse') }}</UiButton>
        </div>
      </UiField>

      <template v-if="!isGroup">
        <UiField :label="label('所屬群組', 'Group')" for="np-group">
          <UiSelect id="np-group" v-model="groupId">
            <option value="">{{ label('無（獨立專案）', 'None (standalone)') }}</option>
            <option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.name }}</option>
          </UiSelect>
        </UiField>

        <UiField :label="label('範本', 'Template')" label-id="np-template">
          <UiChoice
            :model-value="template"
            :options="TEMPLATES.map((t) => ({ value: t.value, label: templateName(t), desc: templateDesc(t) }))"
            labelledby="np-template"
            @update:model-value="template = $event as ProjectTemplate"
          />
        </UiField>
      </template>

      <footer class="np__actions">
        <UiButton @click="goBack">{{ label('取消', 'Cancel') }}</UiButton>
        <UiButton type="submit" variant="primary" :disabled="submitting">{{ primaryLabel }}</UiButton>
      </footer>
    </form>
  </UiPage>
</template>

<style scoped>
.np { display: flex; flex-direction: column; gap: var(--cat-space-4); max-width: 540px; }
.np__row { display: flex; gap: var(--cat-space-2); }
.np__mono { font-family: var(--cat-font-mono); }
.np__actions { display: flex; justify-content: flex-end; gap: var(--cat-space-2); }
</style>
