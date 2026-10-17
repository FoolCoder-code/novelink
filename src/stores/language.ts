import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  PRIMARY_KEY,
  SECONDARY_KEY,
  type PrimaryLanguage,
  type SecondaryLanguage,
  readPrimary,
  readSecondary,
} from '@/i18n/language'
import { useToastStore } from '@/stores/toast'

function persist(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch (error) {
    useToastStore().pushError(error)
  }
}

function applyLang(primary: PrimaryLanguage) {
  document.documentElement.lang = primary
}

/** Primary and secondary interface languages. Persisted like the theme. */
export const useLanguageStore = defineStore('language', () => {
  const primary = ref<PrimaryLanguage>(readPrimary())
  const secondary = ref<SecondaryLanguage>(readSecondary())
  applyLang(primary.value)

  function setPrimary(value: PrimaryLanguage) {
    primary.value = value
    applyLang(value)
    persist(PRIMARY_KEY, value)
  }

  function setSecondary(value: SecondaryLanguage) {
    secondary.value = value
    persist(SECONDARY_KEY, value)
  }

  return { primary, secondary, setPrimary, setSecondary }
})
