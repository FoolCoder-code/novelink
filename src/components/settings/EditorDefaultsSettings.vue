<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import {
  LINE_HEIGHT_RANGE,
  type SpellLanguage,
  useEditorDefaultsStore,
} from '@/stores/editorDefaults'
import { useToastStore } from '@/stores/toast'

const editor = useEditorDefaultsStore()
const toast = useToastStore()
const label = useLabel()

const lineHeightText = ref(String(editor.lineHeight))
const lineHeightInvalid = ref(false)

onMounted(() => editor.load())

watch(
  () => editor.lineHeight,
  (value) => {
    lineHeightText.value = String(value)
    lineHeightInvalid.value = false
  },
)

const spellOptions = computed<{ value: SpellLanguage; text: string }[]>(() => [
  { value: 'follow', text: label('跟隨專案寫作語言', 'Follow project writing language') },
  { value: 'zh-TW', text: label('繁體中文 zh-TW', 'Traditional Chinese zh-TW') },
  { value: 'en-US', text: label('English en-US', 'English en-US') },
])

function commitLineHeight() {
  const { min, max } = LINE_HEIGHT_RANGE
  const value = Number(lineHeightText.value)
  if (!Number.isInteger(value) || value < min || value > max) {
    lineHeightInvalid.value = true
    toast.push(label(`行高請輸入 ${min} 到 ${max} 的整數`, `Line height must be a whole number from ${min} to ${max}`))
    return
  }
  lineHeightInvalid.value = false
  return editor.setLineHeight(value)
}

function onSpellLanguageChange(event: Event) {
  return editor.setSpellLanguage((event.target as HTMLSelectElement).value as SpellLanguage)
}

function toggleParagraphIndent() {
  return editor.setParagraphIndent(!editor.paragraphIndent)
}

function toggleSpellcheck() {
  return editor.setSpellcheck(!editor.spellcheck)
}
</script>

<template>
  <SettingsCard
    heading-id="settings-editor-defaults"
    :title="label('編輯區', 'Editor')"
    :info="label('寫作頁與專注模式的編輯區，所有專案共用', 'The editor of the writing page and focus mode, for every project')"
  >
    <div class="nl-editor-defaults__field" :class="{ 'nl-field--error': lineHeightInvalid }">
      <label for="editor-line-height" class="nl-label">{{ label('行高', 'Line height') }}</label>
      <input
        id="editor-line-height"
        v-model="lineHeightText"
        type="number"
        class="nl-input"
        :min="LINE_HEIGHT_RANGE.min"
        :max="LINE_HEIGHT_RANGE.max"
        :aria-invalid="lineHeightInvalid"
        @change="commitLineHeight"
      />
    </div>

    <div
      class="nl-switch"
      data-setting="paragraph-indent"
      :aria-disabled="!editor.paragraphIndentWorks || undefined"
      :inert="!editor.paragraphIndentWorks || undefined"
    >
      <label for="editor-paragraph-indent">
        {{ label('段落首行縮排', 'Paragraph first-line indent') }}
      </label>
      <button
        id="editor-paragraph-indent"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="editor.paragraphIndent && editor.paragraphIndentWorks"
        :disabled="!editor.paragraphIndentWorks"
        @click="toggleParagraphIndent"
      />
    </div>
    <p v-if="!editor.paragraphIndentWorks" class="nl-help">
      {{ label('這個系統的編輯框無法逐段縮排，所以不縮排。', 'The editor on this system cannot indent each paragraph, so it does not indent.') }}
    </p>

    <div class="nl-switch">
      <label for="editor-spellcheck">
        {{ label('啟用拼字檢查', 'Enable spell check') }}
      </label>
      <button
        id="editor-spellcheck"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="editor.spellcheck"
        @click="toggleSpellcheck"
      />
    </div>

    <div class="nl-editor-defaults__field">
      <label for="editor-spell-language" class="nl-label">{{ label('檢查語言', 'Spell check language') }}</label>
      <select id="editor-spell-language" :value="editor.spellLanguage" class="nl-input" @change="onSpellLanguageChange">
        <option v-for="option in spellOptions" :key="option.value" :value="option.value">
          {{ option.text }}
        </option>
      </select>
    </div>
  </SettingsCard>
</template>

<style scoped>
/* A switch that cannot work here: dimmed and shown off. */
.nl-switch[aria-disabled='true'] { color: var(--ink-disabled); }
.nl-switch[aria-disabled='true'] .nl-switch__track { cursor: default; }
.nl-editor-defaults__field {
  display: grid;
  gap: 6px;
  max-width: 280px;
}
</style>
