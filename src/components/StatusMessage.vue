<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import type { ToastKind } from '@/stores/toast'
import { formatClock } from '@/utils/formatClock'

const toast = useToastStore()
const label = useLabel()
const message = computed(() => toast.current)

function runConfirm() {
  const action = message.value?.action
  toast.clear()
  void action?.onConfirm()
}

function onWindowKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && message.value?.action) toast.clear()
}

onMounted(() => window.addEventListener('keydown', onWindowKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKey))

function labelOf(kind: ToastKind) {
  if (kind === 'error') return label('錯誤：', 'Error:')
  if (kind === 'success') return label('完成：', 'Done:')
  return ''
}
</script>

<template>
  <span class="nl-status-message">
    <!-- Both live regions stay mounted so screen readers announce each change. -->
    <span role="alert" aria-live="assertive" aria-atomic="true">
      <button
        v-if="message?.kind === 'error'"
        type="button"
        class="nl-status-message__button nl-status-message__button--error"
        :aria-label="label('清除訊息', 'Dismiss message')"
        :title="message.text"
        @click="toast.clear()"
      >
        <span class="nl-status-message__text">
          <span class="nl-status-message__label">{{ labelOf('error') }}</span>{{ message.text }}
          <span class="nl-status-message__time" :title="label('時間', 'Time')">· {{ formatClock(message.at) }}</span>
        </span>
      </button>
    </span>
    <span role="status" aria-live="polite" aria-atomic="true">
      <span v-if="message?.action" class="nl-status-message__ask">
        <span class="nl-status-message__text">{{ message.text }}</span>
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="runConfirm">
          {{ message.action.confirmLabel }}
        </button>
        <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="toast.clear()">
          {{ message.action.cancelLabel }}
        </button>
      </span>
      <button
        v-else-if="message && message.kind !== 'error'"
        type="button"
        class="nl-status-message__button"
        :class="`nl-status-message__button--${message.kind}`"
        :aria-label="label('清除訊息', 'Dismiss message')"
        :title="message.text"
        @click="toast.clear()"
      >
        <span class="nl-status-message__text">
          <span v-if="labelOf(message.kind)" class="nl-status-message__label">{{ labelOf(message.kind) }}</span>{{ message.text }}
          <span class="nl-status-message__time" :title="label('時間', 'Time')">· {{ formatClock(message.at) }}</span>
        </span>
      </button>
    </span>
  </span>
</template>

<style scoped>
.nl-status-message {
  display: inline-flex;
  min-width: 0;
}

.nl-status-message__button {
  display: block;
  max-width: 50vw;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  text-align: left;
  cursor: pointer;
}

.nl-status-message__button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.nl-status-message__text {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.nl-status-message__label {
  margin-right: 4px;
}

.nl-status-message__ask {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 50vw;
  font-family: var(--font-mono);
  font-size: 11px;
}

.nl-status-message__ask .nl-status-message__text {
  min-width: 0;
}

.nl-status-message__button--error .nl-status-message__label {
  color: var(--danger);
}

.nl-status-message__button--success .nl-status-message__label {
  color: var(--success);
}

@media (prefers-reduced-motion: reduce) {
  .nl-status-message__button {
    transition: none;
  }
}
</style>
