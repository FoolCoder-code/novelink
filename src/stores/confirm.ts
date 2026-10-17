import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface ConfirmRequest {
  title: string
  text: string
  confirmLabel: string
  danger: boolean
}

/** A yes/no question shown by ConfirmDialog. Resolves true only when confirmed. */
export const useConfirmStore = defineStore('confirm', () => {
  const request = ref<ConfirmRequest | null>(null)
  let pending: ((ok: boolean) => void) | null = null

  function ask(next: ConfirmRequest): Promise<boolean> {
    pending?.(false)
    request.value = next
    return new Promise((resolve) => {
      pending = resolve
    })
  }

  function answer(ok: boolean) {
    const resolve = pending
    pending = null
    request.value = null
    resolve?.(ok)
  }

  return { request, ask, answer }
})
