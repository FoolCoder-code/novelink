<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ENTITY_COLOR_TOKENS, type EntityColorToken, type Shape } from '@/db/entityVisual'

const props = defineProps<{ open: boolean }>()

const emit = defineEmits<{
  close: []
  created: [typeId: string]
}>()

const TITLE_ID = 'nt-title'
const NAME_ID = 'nt-name'
const FOCUSABLE = 'button, input, [tabindex]'

const dialogEl = ref<HTMLElement | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
const name = ref('')
const shape = ref<Shape>('circle')
const color = ref<EntityColorToken>(ENTITY_COLOR_TOKENS[0])
const submitting = ref(false)
const errorMessage = ref('')

const trimmed = computed(() => name.value.trim())
const canSubmit = computed(() => trimmed.value !== '' && !submitting.value)

let returnFocus: HTMLElement | null = null

function activate() {
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  name.value = ''
  shape.value = 'circle'
  color.value = ENTITY_COLOR_TOKENS[0]
  submitting.value = false
  errorMessage.value = ''
  nameInput.value?.focus()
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

      <form class="nl-newtype__form" novalidate>
        <div class="nl-field">
          <label class="nl-label" :for="NAME_ID">名稱 Name</label>
          <input
            :id="NAME_ID"
            ref="nameInput"
            v-model="name"
            class="nl-input"
            type="text"
            maxlength="40"
            autocomplete="off"
          />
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
