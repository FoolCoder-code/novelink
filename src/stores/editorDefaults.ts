import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { readStored, writeStored } from '@/stores/registryValue'
import { textareaIndentsEachLine } from '@/utils/textareaIndent'

export const LINE_HEIGHT_RANGE = { min: 16, max: 48 } as const
export const SPELL_LANGUAGES = ['follow', 'zh-TW', 'en-US'] as const

export type SpellLanguage = (typeof SPELL_LANGUAGES)[number]

const DEFAULT_LINE_HEIGHT = 30
const DEFAULT_SPELL_LANGUAGE: SpellLanguage = 'follow'

function isLineHeight(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= LINE_HEIGHT_RANGE.min && value <= LINE_HEIGHT_RANGE.max
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

const DEFAULT_PARAGRAPH_INDENT = true
const DEFAULT_SPELLCHECK = true

function isSpellLanguage(value: unknown): value is SpellLanguage {
  return (SPELL_LANGUAGES as readonly unknown[]).includes(value)
}

/**
 * The scene editor's line height, first-line indent and spell check. The indent is published on <html> as `--editor-indent`,
 * and stays 0 where the editor's textarea cannot indent every paragraph.
 */
export const useEditorDefaultsStore = defineStore('editorDefaults', () => {
  const lineHeight = ref(DEFAULT_LINE_HEIGHT)
  const paragraphIndent = ref(DEFAULT_PARAGRAPH_INDENT)
  const spellcheck = ref(DEFAULT_SPELLCHECK)
  const spellLanguage = ref<SpellLanguage>(DEFAULT_SPELL_LANGUAGE)
  const paragraphIndentWorks = textareaIndentsEachLine()
  watch(paragraphIndent, (on) => document.documentElement.style.setProperty('--editor-indent', on && paragraphIndentWorks ? '2em' : '0px'), { immediate: true })

  async function load() {
    lineHeight.value = await readStored('editorLineHeight', isLineHeight, DEFAULT_LINE_HEIGHT)
    paragraphIndent.value = await readStored('editorParagraphIndent', isBoolean, DEFAULT_PARAGRAPH_INDENT)
    spellcheck.value = await readStored('editorSpellcheck', isBoolean, DEFAULT_SPELLCHECK)
    spellLanguage.value = await readStored('editorSpellLanguage', isSpellLanguage, DEFAULT_SPELL_LANGUAGE)
  }

  return {
    lineHeight,
    paragraphIndent,
    paragraphIndentWorks,
    spellcheck,
    spellLanguage,
    load,
    setLineHeight: (value: number) => writeStored(lineHeight, 'editorLineHeight', value),
    setParagraphIndent: (value: boolean) => writeStored(paragraphIndent, 'editorParagraphIndent', value),
    setSpellcheck: (value: boolean) => writeStored(spellcheck, 'editorSpellcheck', value),
    setSpellLanguage: (value: SpellLanguage) => writeStored(spellLanguage, 'editorSpellLanguage', value),
  }
})
