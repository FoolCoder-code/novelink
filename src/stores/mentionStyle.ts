import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export const MENTION_STYLES = ['underline', 'tint', 'accent'] as const

export type MentionStyle = (typeof MENTION_STYLES)[number]

const KEY = 'novelink.mentionStyle'
const DEFAULT_STYLE: MentionStyle = 'underline'

function isMentionStyle(value: unknown): value is MentionStyle {
  return typeof value === 'string' && (MENTION_STYLES as readonly string[]).includes(value)
}

export const useMentionStyleStore = defineStore('mentionStyle', () => {
  const saved = localStorage.getItem(KEY)
  const choice = ref<MentionStyle>(isMentionStyle(saved) ? saved : DEFAULT_STYLE)

  function apply() {
    document.documentElement.dataset.mentionStyle = choice.value
  }
  watch(choice, (value) => { localStorage.setItem(KEY, value); apply() }, { immediate: true })

  return { choice }
})
