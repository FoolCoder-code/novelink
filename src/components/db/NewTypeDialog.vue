<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { isIpcError } from '@/api/ipc'
import { createType } from '@/api/world'
import EntityShape from '@/components/db/EntityShape.vue'
import { ENTITY_COLOR_TOKENS, SHAPES, type EntityColorToken, type Shape } from '@/db/entityVisual'
import { useDbStore } from '@/stores/db'

const props = defineProps<{ open: boolean }>()

const emit = defineEmits<{
  close: []
  created: [typeId: string]
}>()

const TITLE_ID = 'nt-title'
const NAME_ID = 'nt-name'
const NAME_MSG_ID = 'nt-name-msg'
const CREATE_FAILED = '建立失敗 Create failed'
const SHAPE_LABEL_ID = 'nt-shape-label'
const COLOR_LABEL_ID = 'nt-color-label'
const FOCUSABLE = 'button, input, [tabindex]'

const SHAPE_OPTIONS: { value: Shape; label: string }[] = [
  { value: 'circle', label: '圓 Circle' },
  { value: 'diamond', label: '菱形 Diamond' },
  { value: 'triangle', label: '三角形 Triangle' },
  { value: 'hexagon', label: '六邊形 Hexagon' },
  { value: 'rounded-square', label: '圓角方形 Rounded square' },
]

const COLOR_OPTIONS: { value: EntityColorToken; label: string }[] = [
  { value: 'entity-character', label: '角色色' },
  { value: 'entity-location', label: '地點色' },
  { value: 'entity-item', label: '物品色' },
  { value: 'entity-faction', label: '勢力色' },
  { value: 'entity-event', label: '事件色' },
]

const db = useDbStore()
const dialogEl = ref<HTMLElement | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const name = ref('')
const shape = ref<Shape>('circle')
const color = ref<EntityColorToken>(ENTITY_COLOR_TOKENS[0])
const touched = ref(false)
const submitting = ref(false)
const errorMessage = ref('')

const trimmed = computed(() => name.value.trim())
const duplicate = computed(
  () =>
    trimmed.value !== '' &&
    db.types.some((t) => t.entryType.name.trim().toLowerCase() === trimmed.value.toLowerCase()),
)
const nameError = computed(() => {
  if (touched.value && trimmed.value === '') return '請輸入名稱'
  return duplicate.value ? '已有同名類型' : ''
})
const canSubmit = computed(() => trimmed.value !== '' && !duplicate.value && !submitting.value)

let returnFocus: HTMLElement | null = null

function activate() {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  name.value = ''
  shape.value = 'circle'
  color.value = ENTITY_COLOR_TOKENS[0]
  touched.value = false
  submitting.value = false
  errorMessage.value = ''
  nameInput.value?.focus()
}

async function submit() {
  if (!canSubmit.value) return
  submitting.value = true
  errorMessage.value = ''
  try {
    const created = await createType(trimmed.value, color.value, shape.value)
    try {
      await db.refresh()
    } catch {
      /* the list reload is best-effort */
    }
    emit('created', created.id)
  } catch (e) {
    errorMessage.value = isIpcError(e) ? e.message : CREATE_FAILED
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
    if (isOpen) activate()
    else restoreFocus()
  },
  { flush: 'post' },
)

onMounted(() => {
  if (props.open) activate()
})

onUnmounted(restoreFocus)

function onRadioKey(e: KeyboardEvent, values: readonly string[], current: string, pick: (v: string) => void) {
  const step = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0
  if (!step) return
  e.preventDefault()
  const group = (e.currentTarget as HTMLElement).closest('[role="radiogroup"]')
  pick(values[(values.indexOf(current) + step + values.length) % values.length])
  nextTick(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
}

function onShapeKey(e: KeyboardEvent) {
  onRadioKey(e, SHAPES, shape.value, (v) => (shape.value = v as Shape))
}

function onColorKey(e: KeyboardEvent) {
  onRadioKey(e, ENTITY_COLOR_TOKENS, color.value, (v) => (color.value = v as EntityColorToken))
}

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

</script>

<template>
  <div v-if="open" class="nl-newtype-scrim" @click.self="emit('close')">
    <section
      ref="dialogEl"
      class="nl-newtype"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="TITLE_ID"
      @keydown.esc.stop="emit('close')"
      @keydown.tab="trapTab"
    >
      <h2 :id="TITLE_ID" class="nl-newtype__title">新增類型 New type</h2>

      <form class="nl-newtype__form" novalidate @submit.prevent="submit">
        <div class="nl-field" :class="{ 'nl-field--error': nameError }">
          <label class="nl-label" :for="NAME_ID">名稱 Name</label>
          <input
            :id="NAME_ID"
            ref="nameInput"
            v-model="name"
            class="nl-input"
            type="text"
            maxlength="40"
            autocomplete="off"
            :aria-invalid="nameError ? 'true' : undefined"
            :aria-describedby="nameError ? NAME_MSG_ID : undefined"
            @input="touched = true"
            @blur="touched = true"
          />
          <p v-if="nameError" :id="NAME_MSG_ID" class="nl-help nl-help--error">
            <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2l7 12H1z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
              <path d="M8 6.5v3M8 11.5v.01" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
            {{ nameError }}
          </p>
        </div>

        <div class="nl-field">
          <span :id="SHAPE_LABEL_ID" class="nl-label">形狀 Shape</span>
          <div role="radiogroup" :aria-labelledby="SHAPE_LABEL_ID" class="nl-newtype__options">
            <button
              v-for="s in SHAPE_OPTIONS"
              :key="s.value"
              type="button"
              role="radio"
              class="nl-newtype__option"
              :aria-checked="shape === s.value ? 'true' : 'false'"
              :tabindex="shape === s.value ? 0 : -1"
              @click="shape = s.value"
              @keydown="onShapeKey"
            >
              <EntityShape :shape="s.value" :color="color" />
              {{ s.label }}
            </button>
          </div>
        </div>

        <div class="nl-field">
          <span :id="COLOR_LABEL_ID" class="nl-label">顏色 Color</span>
          <div role="radiogroup" :aria-labelledby="COLOR_LABEL_ID" class="nl-newtype__options">
            <button
              v-for="c in COLOR_OPTIONS"
              :key="c.value"
              type="button"
              role="radio"
              class="nl-newtype__option"
              :aria-checked="color === c.value ? 'true' : 'false'"
              :tabindex="color === c.value ? 0 : -1"
              @click="color = c.value"
              @keydown="onColorKey"
            >
              <EntityShape :shape="shape" :color="c.value" />
              {{ c.label }}
            </button>
          </div>
        </div>

        <div class="nl-newtype__preview">
          <span class="nl-label">預覽 Preview</span>
          <p class="nl-newtype__preview-row">
            <EntityShape :shape="shape" :color="color" :size="16" />
            <span class="nl-newtype__preview-name">{{ trimmed }}</span>
          </p>
        </div>

        <p v-if="errorMessage" role="alert" class="nl-newtype__alert">{{ errorMessage }}</p>

        <footer class="nl-newtype__actions">
          <button type="button" class="nl-btn nl-btn--secondary" @click="emit('close')">取消 Cancel</button>
          <button type="submit" class="nl-btn nl-btn--primary" :disabled="!canSubmit">建立類型 Create</button>
        </footer>
      </form>
    </section>
  </div>
</template>

<style scoped>
.nl-newtype-scrim {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 110px;
  background: var(--scrim);
}

.nl-newtype {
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

.nl-newtype :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-newtype__title {
  margin: 0;
  font-size: 18px;
  line-height: 26px;
  font-weight: 600;
}

.nl-newtype__form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.nl-newtype .nl-field {
  width: 100%;
}

.nl-newtype__options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.nl-newtype__option {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-0);
  color: var(--ink-muted);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.nl-newtype__option:hover {
  color: var(--ink);
}

.nl-newtype__option[aria-checked='true'] {
  border-color: var(--accent);
  background: var(--surface-3);
  color: var(--ink);
}

.nl-newtype__preview {
  display: grid;
  gap: 6px;
}

.nl-newtype__preview-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--ink);
}

.nl-newtype__alert {
  margin: 0;
  color: var(--danger);
  font-size: 13px;
}

.nl-newtype__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}
</style>
