import { defineStore } from 'pinia'
import { ref } from 'vue'
import { isIpcError } from '@/api/ipc'
import { labelNow } from '@/i18n/label'
import { logError, logInfo } from '@/log'

export type ToastKind = 'error' | 'info' | 'success'

/** Two buttons under an asked message. Cancel and Escape only clear it. */
export interface ToastAction {
  confirmLabel: string
  cancelLabel: string
  onConfirm: () => void | Promise<void>
}

export interface ToastMessage {
  id: number
  text: string
  kind: ToastKind
  /** Epoch milliseconds when the message was pushed. */
  at: number
  action?: ToastAction
}

/** Read at call time so the fallback follows the saved language. */
function genericError(): string {
  return labelNow('操作失敗，請再試一次。', 'Action failed. Try again.')
}

/** The status-bar message. It persists until a new message replaces it or it is cleared. */
export const useToastStore = defineStore('toast', () => {
  const current = ref<ToastMessage | null>(null)
  let next = 1

  function push(text: string, kind: ToastKind = 'error') {
    current.value = { id: next++, text, kind, at: Date.now() }
    if (kind === 'error') logError(text)
    else logInfo(text)
  }

  /** Asks for one confirmation at the status bar. The next message replaces it. */
  function ask(text: string, action: ToastAction) {
    current.value = { id: next++, text, kind: 'info', at: Date.now(), action }
  }

  function pushError(error: unknown, fallback = genericError()) {
    push(isIpcError(error) && error.message ? error.message : fallback, 'error')
  }

  function clear() {
    current.value = null
  }

  return { current, push, ask, pushError, clear }
})
