<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import { effectiveSecondary, type PrimaryLanguage, type SecondaryLanguage } from '@/i18n/language'
import { useLanguageStore } from '@/stores/language'
import UiField from '@/ui/UiField.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiSelect from '@/ui/UiSelect.vue'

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
  <UiPanel heading-id="settings-language" :title="label('語言', 'Language')">
    <div class="nl-language__fields">
      <UiField :label="label('主要語言', 'Primary language')" for="language-primary">
        <UiSelect id="language-primary" v-model="primary">
          <option v-for="option in primaryOptions" :key="option.value" :value="option.value">
            {{ option.text }}
          </option>
        </UiSelect>
      </UiField>
      <UiField :label="label('次要語言', 'Secondary language')" for="language-secondary">
        <UiSelect id="language-secondary" v-model="secondary">
          <option v-for="option in secondaryOptions" :key="option.value" :value="option.value">
            {{ option.text }}
          </option>
        </UiSelect>
      </UiField>
    </div>
  </UiPanel>
</template>

<style scoped>
.nl-language__fields { display: flex; flex-direction: column; gap: var(--cat-space-3); max-width: 320px; }
</style>
