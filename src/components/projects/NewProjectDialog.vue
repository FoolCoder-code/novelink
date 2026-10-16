<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { pickFolder } from '@/api/dialog'
import { isIpcError } from '@/api/ipc'
import { getSetting, type GroupRecord } from '@/api/registry'
import type { ProjectTemplate } from '@/api/session'
import { useSessionStore } from '@/stores/session'
import { folderName } from '@/utils/folderName'

const props = defineProps<{
  open: boolean
  groups: GroupRecord[]
}>()

const emit = defineEmits<{
  close: []
  created: [kind: 'project' | 'group']
}>()

type Kind = 'project' | 'group'

const KINDS: { value: Kind; label: string }[] = [
  { value: 'project', label: '專案 Project' },
  { value: 'group', label: '群組 Group' },
]

const TEMPLATES: { value: ProjectTemplate; label: string }[] = [
  { value: 'blank', label: '空白 — 只有一個場景' },
  { value: 'novel', label: '長篇小說 — 卷／章／場景' },
  { value: 'short', label: '短篇 — 單一文件' },
]

const TITLE_ID = 'np-title'
const DEFAULT_FOLDER_KEY = 'defaultProjectsFolder'
const PATH_EXISTS_MESSAGE = '這個位置已有 Novelink 資料庫，請換一個名稱或位置'
const FOCUSABLE = 'button, input, select, [tabindex]'

const session = useSessionStore()
const dialogEl = ref<HTMLElement | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const kind = ref<Kind>('project')
const name = ref('')
const location = ref('')
const groupId = ref('')
const template = ref<ProjectTemplate>('blank')
const touched = ref(false)
const submitting = ref(false)
const errorMessage = ref('')

const isGroup = computed(() => kind.value === 'group')
const title = computed(() => (isGroup.value ? '新增群組 New group' : '新增專案 New project'))
const primaryLabel = computed(() => (isGroup.value ? '建立群組 Create' : '建立專案 Create'))
const groupOptions = computed(() => props.groups.filter((g) => !g.missing))
const folder = computed(() => folderName(name.value))
const valid = computed(() => folder.value !== '' && location.value !== '')
const canSubmit = computed(() => valid.value && !submitting.value)

const nameError = computed(() => (touched.value && folder.value === '' ? '請輸入名稱' : ''))
const locationError = computed(() => (touched.value && location.value === '' ? '請選擇位置' : ''))
const folderPath = computed(() =>
  folder.value && location.value ? `${location.value.replace(/[\\/]+$/, '')}/${folder.value}` : '',
)

let returnFocus: HTMLElement | null = null

async function activate() {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  kind.value = 'project'
  name.value = ''
  groupId.value = ''
  template.value = 'blank'
  location.value = ''
  touched.value = false
  submitting.value = false
  errorMessage.value = ''
  nameInput.value?.focus()
  await loadDefaultLocation()
}

async function loadDefaultLocation() {
  let saved = ''
  try {
    const parsed: unknown = JSON.parse((await getSetting(DEFAULT_FOLDER_KEY)) ?? 'null')
    if (typeof parsed === 'string') saved = parsed
  } catch {
    /* absent or malformed: leave the location empty */
  }
  if (location.value === '') location.value = saved
}

async function browse() {
  touched.value = true
  const picked = await pickFolder('選擇位置')
  if (picked) location.value = picked
}

function errorText(e: unknown): string {
  if (!isIpcError(e)) return '建立失敗 Create failed'
  return e.code === 'pathExists' ? PATH_EXISTS_MESSAGE : e.message
}

async function submit() {
  if (!canSubmit.value) return
  submitting.value = true
  errorMessage.value = ''
  const target = folderPath.value
  const label = name.value.trim()
  try {
    let done: boolean
    if (isGroup.value) {
      done = await session.createGroup(target, label)
    } else {
      const groupPath = groupOptions.value.find((g) => g.id === groupId.value)?.path ?? null
      done = await session.createProject(target, label, groupPath, template.value)
    }
    if (done) emit('created', kind.value)
  } catch (e) {
    errorMessage.value = errorText(e)
  } finally {
    submitting.value = false
  }
}

function restoreFocus() {
  returnFocus?.focus()
  returnFocus = null
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) void activate()
    else restoreFocus()
  },
  { flush: 'post' },
)

onMounted(() => {
  if (props.open) void activate()
})

onUnmounted(restoreFocus)

function trapTab(e: KeyboardEvent) {
  const root = dialogEl.value
  if (!root) return
  const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0,
  )
  const first = items[0]
  const last = items[items.length - 1]
  if (!first || !last) return
  const active = document.activeElement
  const outside = !root.contains(active)
  if (e.shiftKey && (active === first || outside)) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (active === last || outside)) {
    e.preventDefault()
    first.focus()
  }
}

function onRadioKey(e: KeyboardEvent, values: string[], current: string, pick: (v: string) => void) {
  const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0
  if (!step) return
  e.preventDefault()
  pick(values[(values.indexOf(current) + step + values.length) % values.length])
  nextTick(() => {
    const group = (e.currentTarget as HTMLElement).closest('[role="radiogroup"]')
    group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
  })
}

function onKindKey(e: KeyboardEvent) {
  onRadioKey(e, KINDS.map((k) => k.value), kind.value, (v) => (kind.value = v as Kind))
}

function onTemplateKey(e: KeyboardEvent) {
  onRadioKey(e, TEMPLATES.map((t) => t.value), template.value, (v) => (template.value = v as ProjectTemplate))
}
</script>

<template>
  <div v-if="open" class="nl-newproj-scrim" @click.self="emit('close')">
    <section
      ref="dialogEl"
      class="nl-newproj"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="TITLE_ID"
      @keydown.esc.stop="emit('close')"
      @keydown.tab="trapTab"
    >
      <h2 :id="TITLE_ID" class="nl-newproj__title">{{ title }}</h2>

      <form class="nl-newproj__form" novalidate @submit.prevent="submit">
        <div role="radiogroup" aria-label="類型 Kind" class="nl-seg nl-newproj__kind">
          <button
            v-for="k in KINDS"
            :key="k.value"
            type="button"
            role="radio"
            class="nl-seg__item"
            :aria-checked="kind === k.value ? 'true' : 'false'"
            :tabindex="kind === k.value ? 0 : -1"
            @click="kind = k.value"
            @keydown="onKindKey"
          >
            {{ k.label }}
          </button>
        </div>

        <div class="nl-field" :class="{ 'nl-field--error': nameError }">
          <label class="nl-label" for="np-name">{{ isGroup ? '群組名稱 Name' : '專案名稱 Name' }}</label>
          <input
            id="np-name"
            ref="nameInput"
            v-model="name"
            class="nl-input"
            type="text"
            autocomplete="off"
            :aria-invalid="nameError ? 'true' : undefined"
            :aria-describedby="nameError ? 'np-name-msg' : undefined"
            @input="touched = true"
            @blur="touched = true"
          />
          <p v-if="nameError" id="np-name-msg" class="nl-help nl-help--error">
            <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2l7 12H1z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
              <path d="M8 6.5v3M8 11.5v.01" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            {{ nameError }}
          </p>
        </div>

        <div class="nl-field" :class="{ 'nl-field--error': locationError }">
          <label class="nl-label" for="np-location">位置 Location</label>
          <div class="nl-newproj__row">
            <input
              id="np-location"
              class="nl-input"
              type="text"
              readonly
              :value="location"
              :aria-invalid="locationError ? 'true' : undefined"
              :aria-describedby="locationError || folderPath ? 'np-location-msg' : undefined"
            />
            <button type="button" class="nl-btn nl-btn--secondary" @click="browse">瀏覽 Browse</button>
          </div>
          <p v-if="locationError" id="np-location-msg" class="nl-help nl-help--error">
            <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2l7 12H1z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
              <path d="M8 6.5v3M8 11.5v.01" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            {{ locationError }}
          </p>
          <p v-else-if="folderPath" id="np-location-msg" class="nl-help">{{ folderPath }}</p>
        </div>

        <template v-if="!isGroup">
          <div class="nl-field">
            <label class="nl-label" for="np-group">所屬群組 Group</label>
            <select id="np-group" v-model="groupId" class="nl-input">
              <option value="">無（獨立專案）</option>
              <option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.name }}</option>
            </select>
          </div>

          <div class="nl-field">
            <span id="np-template" class="nl-label">範本 Template</span>
            <div role="radiogroup" aria-labelledby="np-template" class="nl-newproj__cards">
              <button
                v-for="t in TEMPLATES"
                :key="t.value"
                type="button"
                role="radio"
                class="nl-newproj__card"
                :aria-checked="template === t.value ? 'true' : 'false'"
                :tabindex="template === t.value ? 0 : -1"
                @click="template = t.value"
                @keydown="onTemplateKey"
              >
                {{ t.label }}
              </button>
            </div>
          </div>
        </template>

        <p v-if="errorMessage" role="alert" class="nl-newproj__alert">{{ errorMessage }}</p>

        <footer class="nl-newproj__actions">
          <button type="button" class="nl-btn nl-btn--secondary" @click="emit('close')">取消 Cancel</button>
          <button type="submit" class="nl-btn nl-btn--primary" :disabled="!canSubmit">{{ primaryLabel }}</button>
        </footer>
      </form>
    </section>
  </div>
</template>

<style scoped>
.nl-newproj-scrim {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 110px;
  background: var(--scrim);
}

.nl-newproj {
  width: 540px;
  max-width: calc(100vw - 32px);
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  background: var(--surface-2);
  color: var(--ink);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-popover);
  font-family: var(--font-sans);
  font-size: 14px;
  line-height: 22px;
}

.nl-newproj :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-newproj__title {
  margin: 0;
  font-size: 18px;
  line-height: 26px;
  font-weight: 600;
}

.nl-newproj__form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.nl-newproj__alert {
  margin: 0;
  color: var(--danger);
  font-size: 13px;
}

.nl-newproj__kind {
  align-self: flex-start;
}

.nl-newproj .nl-field {
  width: 100%;
}

.nl-newproj__row {
  display: flex;
  gap: 8px;
}

.nl-newproj__row .nl-input {
  flex: 1;
  min-width: 0;
}

.nl-newproj__cards {
  display: flex;
  gap: 8px;
}

.nl-newproj__card {
  flex: 1;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-0);
  color: var(--ink-muted);
  font: inherit;
  font-size: 13px;
  text-align: center;
  cursor: pointer;
}

.nl-newproj__card:hover {
  color: var(--ink);
}

.nl-newproj__card[aria-checked='true'] {
  border-color: var(--accent);
  background: var(--surface-3);
  color: var(--ink);
}

.nl-newproj__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}
</style>
