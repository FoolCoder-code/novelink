<script setup lang="ts">
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import { effectiveSecondary, type PrimaryLanguage, type SecondaryLanguage } from '@/i18n/language'
import { useLanguageStore } from '@/stores/language'

const language = useLanguageStore()
const label = useLabel()

/** Each language by its own name, so its speakers find it whatever the interface shows. */
const languages = [
  { value: 'zh-Hant' as const, text: '繁體中文' },
  { value: 'en' as const, text: 'English' },
]

const secondaryOptions = computed<{ value: SecondaryLanguage; text: string }[]>(() => [
  { value: 'off', text: label('停用', 'Disabled') },
  ...languages.filter((option) => option.value !== language.primary),
])

const primary = computed({
  get: () => language.primary,
  set: (value: PrimaryLanguage) => language.setPrimary(value),
})

const secondary = computed({
  get: () => effectiveSecondary(language.primary, language.secondary),
  set: (value: SecondaryLanguage) => language.setSecondary(value),
})
</script>

<template>
  <SettingsCard heading-id="settings-language" :title="label('語言', 'Language')">
    <div class="nl-field">
      <label for="language-primary" class="nl-label">{{ label('主要語言', 'Primary language') }}</label>
      <select id="language-primary" v-model="primary" class="nl-input">
        <option v-for="option in languages" :key="option.value" :value="option.value" :lang="option.value">
          {{ option.text }}
        </option>
      </select>
    </div>
    <div class="nl-field">
      <label for="language-secondary" class="nl-label">{{ label('次要語言', 'Secondary language') }}</label>
      <select id="language-secondary" v-model="secondary" class="nl-input">
        <option v-for="option in secondaryOptions" :key="option.value" :value="option.value" :lang="option.value === 'off' ? undefined : option.value">
          {{ option.text }}
        </option>
      </select>
    </div>
  </SettingsCard>
</template>
