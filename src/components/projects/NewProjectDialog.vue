<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ChevronDown, X } from 'lucide-vue-next'
import { pickFolder } from '@/api/dialog'
import { isIpcError } from '@/api/ipc'
import type { GroupRecord } from '@/api/registry'
import type { ProjectTemplate } from '@/api/session'
import { useLabel } from '@/i18n/label'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import { folderName } from '@/utils/folderName'

const props = defineProps<{
  open: boolean
  groups: GroupRecord[]
  /** The group a new project starts in; empty for none. */
  groupId?: string
}>()

const emit = defineEmits<{
  close: []
  created: [kind: 'project' | 'group']
}>()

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

const TITLE_ID = 'np-title'
function pathExistsMessage(): string {
  return label('這個位置已有 Novelink 資料庫，請換一個名稱或位置', 'A Novelink database already exists here. Choose another name or location.')
}
const FOCUSABLE = 'button, input, select, [tabindex]'

const session = useSessionStore()
const settings = useSettingsStore()
const toast = useToastStore()
const dialogEl = ref<HTMLElement | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const locationInput = ref<HTMLInputElement | null>(null)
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
const groupOptions = computed(() => props.groups.filter((g) => !g.missing))
const folder = computed(() => folderName(name.value))
const nameInvalid = computed(() => attempted.value && folder.value === '')
const locationInvalid = computed(() => attempted.value && location.value === '')
const finalPath = computed(() =>
  folder.value && location.value ? `${location.value.replace(/[\\/]+$/, '')}/${folder.value}` : location.value,
)

let returnFocus: HTMLElement | null = null

async function activate() {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  kind.value = 'project'
  name.value = ''
  groupId.value = props.groupId ?? ''
  template.value = 'blank'
  location.value = ''
  locationTouched.value = false
  attempted.value = false
  submitting.value = false
  nameInput.value?.focus()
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
  if (folder.value === '') return { message: label('請輸入名稱', 'Enter a name'), focus: () => nameInput.value?.focus() }
  if (location.value === '') return { message: label('請選擇位置', 'Choose a location'), focus: () => locationInput.value?.focus() }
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
        )
    if (!done) return
    toast.push(
      isGroup.value
        ? label(`已建立群組「${projectName}」`, `Created group "${projectName}"`)
        : label(`已建立專案「${projectName}」`, `Created project "${projectName}"`),
      'success',
    )
    emit('created', kind.value)
  } catch (e) {
    if (isIpcError(e) && e.code === 'pathExists') toast.push(pathExistsMessage())
    else toast.pushError(e, label('建立失敗', 'Create failed'))
  } finally {
    submitting.value = false
  }
}

// Close only when the press also started on the scrim, so a text-selection drag that ends outside the dialog does not close it.
let pressedOnScrim = false

function onScrimDown(e: MouseEvent) {
  pressedOnScrim = e.target === e.currentTarget
}

function onScrimClick() {
  if (pressedOnScrim) emit('close')
  pressedOnScrim = false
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
  onRadioKey(e, KINDS.value.map((k) => k.value), kind.value, (v) => (kind.value = v as Kind))
}

function onTemplateKey(e: KeyboardEvent) {
  onRadioKey(e, TEMPLATES.map((t) => t.value), template.value, (v) => (template.value = v as ProjectTemplate))
}
</script>

<template>
  <Teleport to="body">
  <div v-if="open" class="nl-newproj-scrim" @mousedown="onScrimDown" @click.self="onScrimClick">
    <section
      ref="dialogEl"
      class="nl-newproj"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="TITLE_ID"
      @keydown.esc.stop="emit('close')"
      @keydown.tab="trapTab"
    >
      <header class="nl-newproj__head">
        <h2 :id="TITLE_ID" class="nl-newproj__title">{{ title }}</h2>
        <button type="button" class="nl-newproj__close" :aria-label="label('關閉', 'Close')" @click="emit('close')">
          <X aria-hidden="true" />
        </button>
      </header>

      <form class="nl-newproj__form" novalidate @submit.prevent="submit">
        <div role="radiogroup" :aria-label="label('類型', 'Kind')" class="nl-seg nl-newproj__kind">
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

        <div class="nl-field" :class="{ 'nl-field--error': nameInvalid }">
          <label class="nl-label" for="np-name">{{ isGroup ? label('群組名稱', 'Name') : label('專案名稱', 'Name') }}</label>
          <input
            id="np-name"
            ref="nameInput"
            v-model="name"
            class="nl-input"
            type="text"
            autocomplete="off"
            :aria-invalid="nameInvalid ? 'true' : undefined"
          />
        </div>

        <div class="nl-field" :class="{ 'nl-field--error': locationInvalid }">
          <label class="nl-label" for="np-location">{{ label('位置', 'Location') }}</label>
          <div class="nl-newproj__row">
            <input
              id="np-location"
              ref="locationInput"
              class="nl-input nl-newproj__mono"
              type="text"
              readonly
              :aria-label="label('位置（最終路徑）', 'Location (final path)')"
              :value="finalPath"
              :aria-invalid="locationInvalid ? 'true' : undefined"
            />
            <button type="button" class="nl-btn nl-btn--secondary" @click="browse">{{ label('瀏覽', 'Browse') }}</button>
          </div>
        </div>

        <template v-if="!isGroup">
          <div class="nl-field">
            <label class="nl-label" for="np-group">{{ label('所屬群組', 'Group') }}</label>
            <div class="nl-newproj__select">
              <select id="np-group" v-model="groupId" class="nl-input">
                <option value="">{{ label('無（獨立專案）', 'None (standalone)') }}</option>
                <option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.name }}</option>
              </select>
              <ChevronDown aria-hidden="true" />
            </div>
          </div>

          <div class="nl-field">
            <span id="np-template" class="nl-label">{{ label('範本', 'Template') }}</span>
            <div role="radiogroup" aria-labelledby="np-template" class="nl-newproj__cards">
              <button
                v-for="t in TEMPLATES"
                :key="t.value"
                type="button"
                role="radio"
                class="nl-newproj__card"
                :aria-checked="template === t.value ? 'true' : 'false'"
                :aria-label="`${templateName(t)} ${templateDesc(t)}`"
                :tabindex="template === t.value ? 0 : -1"
                @click="template = t.value"
                @keydown="onTemplateKey"
              >
                <span class="nl-newproj__card-name">{{ templateName(t) }}</span>
                <span class="nl-newproj__card-desc">{{ templateDesc(t) }}</span>
              </button>
            </div>
          </div>
        </template>

        <footer class="nl-newproj__actions">
          <button type="button" class="nl-btn nl-btn--secondary" @click="emit('close')">{{ label('取消', 'Cancel') }}</button>
          <button type="submit" class="nl-btn nl-btn--primary" :disabled="submitting">{{ primaryLabel }}</button>
        </footer>
      </form>
    </section>
  </div>
  </Teleport>
</template>

<style scoped>
.nl-newproj-scrim {
  position: fixed;
  inset: 0;
  z-index: var(--layer-dialog);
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

.nl-newproj__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.nl-newproj__title {
  margin: 0;
  font-size: 18px;
  line-height: 26px;
  font-weight: 600;
}

.nl-newproj__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin-left: auto;
  padding: 0;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink-muted);
  cursor: pointer;
}

.nl-newproj__close svg { width: 14px; height: 14px; }

.nl-newproj__mono {
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
}

.nl-newproj__select {
  position: relative;
  display: flex;
  align-items: center;
}

.nl-newproj__select select {
  width: 100%;
  padding-right: 28px;
  appearance: none;
}

.nl-newproj__select svg {
  position: absolute;
  right: 10px;
  width: 14px;
  height: 14px;
  color: var(--ink-muted);
  pointer-events: none;
}

.nl-newproj__form {
  display: flex;
  flex-direction: column;
  gap: 14px;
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
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  color: var(--ink);
  font-family: var(--font-sans);
  text-align: left;
  cursor: pointer;
}

.nl-newproj__card-name,
.nl-newproj__card-desc {
  display: block;
}

.nl-newproj__card-name {
  font-size: 14px;
  font-weight: 500;
}

.nl-newproj__card-desc {
  color: var(--ink-muted);
  font-size: 12px;
  line-height: 16px;
}

.nl-newproj__card[aria-checked='true'] {
  border: 1.5px solid var(--accent-text);
  background: var(--accent-tint);
}

.nl-newproj__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.nl-newproj__actions .nl-btn {
  max-width: 100%;
  height: auto;
  min-height: var(--control-md);
  white-space: normal;
  text-align: center;
}
</style>
