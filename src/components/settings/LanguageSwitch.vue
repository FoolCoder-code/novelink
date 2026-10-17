<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import { effectiveSecondary, type PrimaryLanguage, type SecondaryLanguage } from '@/i18n/language'
import { useLanguageStore } from '@/stores/language'

const language = useLanguageStore()
const label = useLabel()

const primaryOptions = computed(() => [
  { value: 'zh-Hant' as const, text: label('繁體中文', 'Traditional Chinese') },
  { value: 'en' as const, text: label('英文', 'English') },
])

const secondaryOptions = computed<{ value: SecondaryLanguage; text: string }[]>(() => [
  { value: 'off', text: label('停用', 'Disabled') },
  ...primaryOptions.value.filter((option) => option.value !== language.primary),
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
  <section class="nl-language" aria-labelledby="settings-language">
    <h2 id="settings-language" class="nl-language__heading">{{ label('語言', 'Language') }}</h2>
    <div class="nl-field">
      <label for="language-primary" class="nl-label">{{ label('主要語言', 'Primary language') }}</label>
      <select id="language-primary" v-model="primary" class="nl-input">
        <option v-for="option in primaryOptions" :key="option.value" :value="option.value">
          {{ option.text }}
        </option>
      </select>
    </div>
    <div class="nl-field">
      <label for="language-secondary" class="nl-label">{{ label('次要語言', 'Secondary language') }}</label>
      <select id="language-secondary" v-model="secondary" class="nl-input">
        <option v-for="option in secondaryOptions" :key="option.value" :value="option.value">
          {{ option.text }}
        </option>
      </select>
    </div>
  </section>
</template>

<style scoped>
.nl-language {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 32px;
}

.nl-language__heading {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
</style>
