<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useConfirmStore } from '@/stores/confirm'
import { useLabel } from '@/i18n/label'
import { useDirtyStore } from '@/stores/dirty'

const TITLE_ID = 'cd-title'
const TEXT_ID = 'cd-text'
const FOCUSABLE = 'button, input, select, [tabindex]'

const label = useLabel()
const dirty = useDirtyStore()
const confirm = useConfirmStore()
const dialogEl = ref<HTMLElement | null>(null)
const cancelBtn = ref<HTMLButtonElement | null>(null)
const typed = ref('')
const confirmBlocked = computed(() => {
  const required = confirm.request?.requireText
  return required !== undefined && typed.value !== required
})
let returnFocus: HTMLElement | null = null

watch(
  () => confirm.request,
  () => {
    typed.value = ''
  },
)

watch(
  () => dirty.confirmOpen || confirm.request !== null,
  (isOpen) => {
    if (isOpen) {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      cancelBtn.value?.focus()
    } else {
      returnFocus?.focus()
      returnFocus = null
    }
  },
  { flush: 'post' },
)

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
  <div v-if="dirty.confirmOpen" class="nl-confirm-scrim">
    <section
      ref="dialogEl"
      class="nl-confirm"
      role="alertdialog"
      aria-modal="true"
      :aria-labelledby="TITLE_ID"
      :aria-describedby="TEXT_ID"
      @keydown.esc.stop="dirty.answer('cancel')"
      @keydown.tab="trapTab"
    >
      <h2 :id="TITLE_ID" class="nl-confirm__title">{{ label('有未儲存的變更', 'Unsaved changes') }}</h2>
      <p :id="TEXT_ID" class="nl-confirm__text">{{ label('離開前要儲存目前的變更嗎？', 'Save your current changes before leaving?') }}</p>

      <footer class="nl-confirm__actions">
        <button ref="cancelBtn" type="button" class="nl-btn nl-btn--secondary" @click="dirty.answer('cancel')">
          {{ label('取消', 'Cancel') }}
        </button>
        <button type="button" class="nl-btn nl-btn--secondary nl-confirm__danger" @click="dirty.answer('discard')">
          {{ label('捨棄', 'Discard') }}
        </button>
        <button type="button" class="nl-btn nl-btn--primary" @click="dirty.answer('save')">{{ label('儲存', 'Save') }}</button>
      </footer>
    </section>
  </div>
  <div v-else-if="confirm.request" class="nl-confirm-scrim">
    <section
      ref="dialogEl"
      class="nl-confirm"
      role="alertdialog"
      aria-modal="true"
      :aria-labelledby="TITLE_ID"
      :aria-describedby="TEXT_ID"
      @keydown.esc.stop="confirm.answer(false)"
      @keydown.tab="trapTab"
    >
      <h2 :id="TITLE_ID" class="nl-confirm__title">{{ confirm.request.title }}</h2>
      <p :id="TEXT_ID" class="nl-confirm__text">{{ confirm.request.text }}</p>
      <label v-if="confirm.request.requireText !== undefined" class="nl-confirm__field">
        <span>{{ label('輸入名稱以確認', 'Type the name to confirm') }}</span>
        <input v-model="typed" class="nl-input" type="text" autocomplete="off" />
      </label>

      <footer class="nl-confirm__actions">
        <button ref="cancelBtn" type="button" class="nl-btn nl-btn--secondary" @click="confirm.answer(false)">
          {{ label('取消', 'Cancel') }}
        </button>
        <template v-if="confirm.request.choices">
          <button
            v-for="choice in confirm.request.choices"
            :key="choice.value"
            type="button"
            class="nl-btn nl-btn--secondary"
            :disabled="choice.disabled"
            @click="confirm.pick(choice.value)"
          >
            {{ choice.label }}
          </button>
        </template>
        <button
          v-else
          type="button"
          class="nl-btn nl-btn--secondary"
          :class="{ 'nl-confirm__danger': confirm.request.danger }"
          :disabled="confirmBlocked"
          @click="confirm.answer(true)"
        >
          {{ confirm.request.confirmLabel }}
        </button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.nl-confirm-scrim {
  position: fixed;
  inset: 0;
  z-index: var(--layer-dialog);
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 110px;
  background: var(--scrim);
}

.nl-confirm {
  width: 420px;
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

.nl-confirm :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-confirm__title {
  margin: 0;
  font-size: 18px;
  line-height: 26px;
  font-weight: 600;
}

.nl-confirm__text {
  margin: 0;
  color: var(--ink-muted);
  /* A long question puts each of its parts on a line of its own. */
  white-space: pre-line;
}

.nl-confirm__field {
  display: grid;
  gap: 6px;
  color: var(--ink-muted);
  font-size: 13px;
}

.nl-confirm__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.nl-confirm__danger {
  color: var(--danger);
}

.nl-confirm__actions .nl-btn {
  max-width: 100%;
  height: auto;
  min-height: var(--control-md);
  white-space: normal;
  text-align: center;
}
</style>
