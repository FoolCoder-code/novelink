import { defineStore } from 'pinia'
import { ref } from 'vue'
import { readStored, writeStored } from '@/stores/registryValue'

export const LINE_HEIGHT_RANGE = { min: 16, max: 48 } as const
export const AUTOSAVE_SECONDS = [5, 15, 30, 60] as const
export const SPELL_LANGUAGES = ['follow', 'zh-TW', 'en-US'] as const

export type AutosaveSeconds = (typeof AUTOSAVE_SECONDS)[number]
export type SpellLanguage = (typeof SPELL_LANGUAGES)[number]

const DEFAULT_LINE_HEIGHT = 30
const DEFAULT_AUTOSAVE: AutosaveSeconds = 5
const DEFAULT_SPELL_LANGUAGE: SpellLanguage = 'follow'

function isLineHeight(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= LINE_HEIGHT_RANGE.min && value <= LINE_HEIGHT_RANGE.max
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

const DEFAULT_PARAGRAPH_INDENT = true
const DEFAULT_SPELLCHECK = true

function isAutosave(value: unknown): value is AutosaveSeconds {
  return (AUTOSAVE_SECONDS as readonly unknown[]).includes(value)
}

function isSpellLanguage(value: unknown): value is SpellLanguage {
  return (SPELL_LANGUAGES as readonly unknown[]).includes(value)
}

/** New-project editor defaults. Stored only; the editor does not read them yet. */
export const useEditorDefaultsStore = defineStore('editorDefaults', () => {
  const lineHeight = ref(DEFAULT_LINE_HEIGHT)
  const paragraphIndent = ref(DEFAULT_PARAGRAPH_INDENT)
  const autosave = ref<AutosaveSeconds>(DEFAULT_AUTOSAVE)
  const spellcheck = ref(DEFAULT_SPELLCHECK)
  const spellLanguage = ref<SpellLanguage>(DEFAULT_SPELL_LANGUAGE)

  async function load() {
    lineHeight.value = await readStored('editorLineHeight', isLineHeight, DEFAULT_LINE_HEIGHT)
    paragraphIndent.value = await readStored('editorParagraphIndent', isBoolean, DEFAULT_PARAGRAPH_INDENT)
    autosave.value = await readStored('editorAutosaveSeconds', isAutosave, DEFAULT_AUTOSAVE)
    spellcheck.value = await readStored('editorSpellcheck', isBoolean, DEFAULT_SPELLCHECK)
    spellLanguage.value = await readStored('editorSpellLanguage', isSpellLanguage, DEFAULT_SPELL_LANGUAGE)
  }

  return {
    lineHeight,
    paragraphIndent,
    autosave,
    spellcheck,
    spellLanguage,
    load,
    setLineHeight: (value: number) => writeStored(lineHeight, 'editorLineHeight', value),
    setParagraphIndent: (value: boolean) => writeStored(paragraphIndent, 'editorParagraphIndent', value),
    setAutosave: (value: AutosaveSeconds) => writeStored(autosave, 'editorAutosaveSeconds', value),
    setSpellcheck: (value: boolean) => writeStored(spellcheck, 'editorSpellcheck', value),
    setSpellLanguage: (value: SpellLanguage) => writeStored(spellLanguage, 'editorSpellLanguage', value),
  }
})
