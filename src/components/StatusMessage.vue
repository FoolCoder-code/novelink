<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import type { ToastKind } from '@/stores/toast'

const toast = useToastStore()
const label = useLabel()
const message = computed(() => toast.current)

function labelOf(kind: ToastKind) {
  if (kind === 'error') return label('錯誤：', 'Error:')
  if (kind === 'success') return label('完成：', 'Done:')
  return ''
}

/** Local 24-hour HH:MM of a message's push time. */
function clockOf(at: number) {
  const date = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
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
          <span class="nl-status-message__time" :title="label('時間', 'Time')">· {{ clockOf(message.at) }}</span>
        </span>
      </button>
    </span>
    <span role="status" aria-live="polite" aria-atomic="true">
      <button
        v-if="message && message.kind !== 'error'"
        type="button"
        class="nl-status-message__button"
        :class="`nl-status-message__button--${message.kind}`"
        :aria-label="label('清除訊息', 'Dismiss message')"
        :title="message.text"
        @click="toast.clear()"
      >
        <span class="nl-status-message__text">
          <span v-if="labelOf(message.kind)" class="nl-status-message__label">{{ labelOf(message.kind) }}</span>{{ message.text }}
          <span class="nl-status-message__time" :title="label('時間', 'Time')">· {{ clockOf(message.at) }}</span>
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
