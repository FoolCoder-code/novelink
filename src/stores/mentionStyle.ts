import { defineStore } from 'pinia'
import { reactive, watch } from 'vue'

export type MentionEffects = { underline: boolean; tint: boolean; accent: boolean }

const KEYS: Record<keyof MentionEffects, string> = {
  underline: 'novelink.mentionUnderline',
  tint: 'novelink.mentionTint',
  accent: 'novelink.mentionAccent',
}
const LEGACY_KEY = 'novelink.mentionStyle'
const DEFAULT_EFFECTS: MentionEffects = { underline: true, tint: false, accent: false }
// The old single choice, as the equivalent switches.
const LEGACY_EFFECTS = new Map<string, MentionEffects>([
  ['underline', DEFAULT_EFFECTS],
  ['tint', { underline: true, tint: true, accent: true }],
  ['accent', { underline: false, tint: false, accent: true }],
])

function load(): MentionEffects {
  const effects = { ...(LEGACY_EFFECTS.get(localStorage.getItem(LEGACY_KEY) ?? '') ?? DEFAULT_EFFECTS) }
  for (const effect of Object.keys(KEYS) as (keyof MentionEffects)[]) {
    const saved = localStorage.getItem(KEYS[effect])
    if (saved !== null) effects[effect] = saved === 'true'
  }
  return effects
}

export const useMentionStyleStore = defineStore('mentionStyle', () => {
  const effects = reactive<MentionEffects>(load())

  function apply() {
    const dataset = document.documentElement.dataset
    dataset.mentionUnderline = effects.underline ? 'on' : 'off'
    dataset.mentionTint = effects.tint ? 'on' : 'off'
    dataset.mentionAccent = effects.accent ? 'on' : 'off'
    for (const effect of Object.keys(KEYS) as (keyof MentionEffects)[]) {
      localStorage.setItem(KEYS[effect], String(effects[effect]))
    }
  }
  watch(effects, apply, { immediate: true })

  return { effects }
})
