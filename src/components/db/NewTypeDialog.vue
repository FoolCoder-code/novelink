<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { createType } from '@/api/world'
import EntityShape from '@/components/db/EntityShape.vue'
import EntityTag from '@/components/EntityTag.vue'
import {
  ENTITY_COLOR_TOKENS,
  isHexColor,
  normalizeHexColor,
  SHAPES,
  type EntityColorToken,
  type HexColor,
  type Shape,
} from '@/db/entityVisual'
import { useLabel } from '@/i18n/label'
import { useDbStore } from '@/stores/db'
import { useToastStore } from '@/stores/toast'

const props = defineProps<{ open: boolean }>()

const emit = defineEmits<{
  close: []
  created: [typeId: string]
}>()

const TITLE_ID = 'nt-title'
const NAME_ID = 'nt-name'
const SHAPE_LABEL_ID = 'nt-shape-label'
const COLOR_LABEL_ID = 'nt-color-label'
const FOCUSABLE = 'button, input, [tabindex]'
const CUSTOM = 'custom'
const DEFAULT_CUSTOM: HexColor = '#808080'
type ColorChoice = EntityColorToken | typeof CUSTOM
const COLOR_CHOICES: ColorChoice[] = [...ENTITY_COLOR_TOKENS, CUSTOM]

const db = useDbStore()
const toast = useToastStore()
const label = useLabel()

const shapeOptions = computed<{ value: Shape; label: string }[]>(() => [
  { value: 'circle', label: label('圓', 'Circle') },
  { value: 'diamond', label: label('菱形', 'Diamond') },
  { value: 'triangle', label: label('三角形', 'Triangle') },
  { value: 'hexagon', label: label('六邊形', 'Hexagon') },
  { value: 'rounded-square', label: label('圓角方形', 'Rounded square') },
])

const colorOptions = computed<{ value: EntityColorToken; label: string }[]>(() => [
  { value: 'entity-character', label: label('角色色', 'Character color') },
  { value: 'entity-location', label: label('地點色', 'Location color') },
  { value: 'entity-item', label: label('物品色', 'Item color') },
  { value: 'entity-faction', label: label('勢力色', 'Faction color') },
  { value: 'entity-event', label: label('事件色', 'Event color') },
])
const dialogEl = ref<HTMLElement | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const name = ref('')
const shape = ref<Shape>('circle')
const colorChoice = ref<ColorChoice>(ENTITY_COLOR_TOKENS[0])
const customColor = ref<HexColor>(DEFAULT_CUSTOM)
const chosenColor = computed<string>(() =>
  colorChoice.value === CUSTOM ? normalizeHexColor(customColor.value) : colorChoice.value,
)
const attempted = ref(false)
const submitting = ref(false)

const trimmed = computed(() => name.value.trim())
const duplicate = computed(
  () =>
    trimmed.value !== '' &&
    db.types.some((t) => t.entryType.name.trim().toLowerCase() === trimmed.value.toLowerCase()),
)
const problem = computed(() => {
  if (trimmed.value === '') return label('請輸入名稱', 'Enter a name')
  return duplicate.value ? label('已有同名類型', 'A type with this name exists') : ''
})
const invalid = computed(() => attempted.value && problem.value !== '')

let returnFocus: HTMLElement | null = null

function activate() {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  name.value = ''
  shape.value = 'circle'
  colorChoice.value = ENTITY_COLOR_TOKENS[0]
  customColor.value = DEFAULT_CUSTOM
  attempted.value = false
  submitting.value = false
  nameInput.value?.focus()
}

async function submit() {
  if (submitting.value) return
  attempted.value = true
  if (problem.value) {
    toast.push(problem.value, 'error')
    nameInput.value?.focus()
    return
  }
  submitting.value = true
  try {
    const created = await createType(trimmed.value, chosenColor.value, shape.value)
    try {
      await db.refresh()
    } catch {
      /* the list reload is best-effort */
    }
    emit('created', created.id)
  } catch (e) {
    toast.pushError(e, label('建立失敗', 'Create failed'))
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
  onRadioKey(e, COLOR_CHOICES, colorChoice.value, (v) => (colorChoice.value = v as ColorChoice))
}

// Space or Enter selects the custom radio only; the color input inside keeps its own keys.
function onCustomKey(e: KeyboardEvent) {
  if (e.target === e.currentTarget && (e.key === ' ' || e.key === 'Enter')) {
    e.preventDefault()
    colorChoice.value = CUSTOM
    return
  }
  onColorKey(e)
}

function onCustomInput(e: Event) {
  const value = (e.target as HTMLInputElement).value
  if (!isHexColor(value)) return
  customColor.value = value
  colorChoice.value = CUSTOM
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
  <Teleport to="body">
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
      <h2 :id="TITLE_ID" class="nl-newtype__title">{{ label('新增類型', 'New type') }}</h2>

      <form class="nl-newtype__form" novalidate @submit.prevent="submit">
        <div class="nl-field" :class="{ 'nl-field--error': invalid }">
          <label class="nl-label" :for="NAME_ID">{{ label('名稱', 'Name') }}</label>
          <input
            :id="NAME_ID"
            ref="nameInput"
            v-model="name"
            class="nl-input"
            type="text"
            maxlength="40"
            autocomplete="off"
            :aria-invalid="invalid ? 'true' : undefined"
          />
        </div>

        <div class="nl-field">
          <span :id="SHAPE_LABEL_ID" class="nl-label">{{ label('形狀', 'Shape') }}</span>
          <div role="radiogroup" :aria-labelledby="SHAPE_LABEL_ID" class="nl-newtype__options">
            <button
              v-for="s in shapeOptions"
              :key="s.value"
              type="button"
              role="radio"
              class="nl-newtype__option"
              :aria-checked="shape === s.value ? 'true' : 'false'"
              :tabindex="shape === s.value ? 0 : -1"
              @click="shape = s.value"
              @keydown="onShapeKey"
            >
              <EntityShape :shape="s.value" :color="chosenColor" />
              {{ s.label }}
            </button>
          </div>
        </div>

        <div class="nl-field">
          <span :id="COLOR_LABEL_ID" class="nl-label">{{ label('顏色', 'Color') }}</span>
          <div role="radiogroup" :aria-labelledby="COLOR_LABEL_ID" class="nl-newtype__options">
            <button
              v-for="c in colorOptions"
              :key="c.value"
              type="button"
              role="radio"
              class="nl-newtype__option"
              :aria-checked="colorChoice === c.value ? 'true' : 'false'"
              :tabindex="colorChoice === c.value ? 0 : -1"
              @click="colorChoice = c.value"
              @keydown="onColorKey"
            >
              <EntityShape :shape="shape" :color="c.value" />
              {{ c.label }}
            </button>
            <label
              role="radio"
              class="nl-newtype__option"
              :aria-checked="colorChoice === CUSTOM ? 'true' : 'false'"
              :tabindex="colorChoice === CUSTOM ? 0 : -1"
              @click="colorChoice = CUSTOM"
              @keydown="onCustomKey"
            >
              <span class="nl-newtype__swatch">
                <EntityShape :shape="shape" :color="customColor" :size="12" />
              </span>
              <span class="nl-newtype__text">{{ label('自訂', 'Custom') }}</span>
              <input
                class="nl-newtype__picker"
                type="color"
                :aria-label="label('自訂顏色', 'Custom color')"
                :value="customColor"
                @input="onCustomInput"
              />
            </label>
          </div>
        </div>

        <div class="nl-newtype__preview">
          <span class="nl-label">{{ label('預覽', 'Preview') }}</span>
          <p class="nl-newtype__preview-row">
            <EntityTag :shape="shape" :color="chosenColor" :text="trimmed || label('類型名稱', 'Type name')" />
          </p>
        </div>

        <footer class="nl-newtype__actions">
          <button type="button" class="nl-btn nl-btn--secondary" @click="emit('close')">{{ label('取消', 'Cancel') }}</button>
          <button type="submit" class="nl-btn nl-btn--primary" :disabled="submitting">{{ label('建立類型', 'Create') }}</button>
        </footer>
      </form>
    </section>
  </div>
  </Teleport>
</template>

<style scoped>
.nl-newtype-scrim {
  position: fixed;
  inset: 0;
  z-index: var(--layer-dialog);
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
  position: relative;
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

.nl-newtype__option:has(.nl-newtype__picker:focus-visible) {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-newtype__swatch {
  display: inline-flex;
  width: 12px;
  height: 12px;
  border-radius: 2px;
}

.nl-newtype__picker {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  border: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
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

.nl-newtype__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}
</style>
