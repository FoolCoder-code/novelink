import { defineStore } from 'pinia'
import { ref } from 'vue'

/** One answer of a choose request. A disabled choice shows dimmed and cannot be picked. */
export interface ConfirmChoice {
  value: string
  label: string
  disabled?: boolean
}

export interface ConfirmRequest {
  title: string
  text: string
  /** The one answer of a yes/no question. A choose request has `choices` instead. */
  confirmLabel?: string
  danger?: boolean
  /** When set, confirm stays disabled until the user types exactly this text. */
  requireText?: string
  choices?: ConfirmChoice[]
}

/**
 * A question shown by ConfirmDialog: yes or no (`ask`), or one of several answers (`choose`). Cancel is always there.
 */
export const useConfirmStore = defineStore('confirm', () => {
  const request = ref<ConfirmRequest | null>(null)
  let pending: ((value: string | null) => void) | null = null

  function open(next: ConfirmRequest): Promise<string | null> {
    pending?.(null)
    request.value = next
    return new Promise((resolve) => {
      pending = resolve
    })
  }

  /** Resolves true only when confirmed. */
  async function ask(next: ConfirmRequest & { confirmLabel: string; danger: boolean }): Promise<boolean> {
    return (await open({ ...next, choices: undefined })) !== null
  }

  /** Resolves the value of the picked choice, or null when cancelled. */
  function choose(next: Omit<ConfirmRequest, 'confirmLabel' | 'danger' | 'requireText'> & { choices: ConfirmChoice[] }): Promise<string | null> {
    return open(next)
  }

  function pick(value: string | null) {
    const resolve = pending
    pending = null
    request.value = null
    resolve?.(value)
  }

  function answer(ok: boolean) {
    pick(ok ? 'confirm' : null)
  }

  return { request, ask, choose, pick, answer }
})
