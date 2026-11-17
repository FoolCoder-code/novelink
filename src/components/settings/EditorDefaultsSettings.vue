<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useLabel } from '@/i18n/label'
import {
  AUTOSAVE_SECONDS,
  LINE_HEIGHT_RANGE,
  type AutosaveSeconds,
  type SpellLanguage,
  useEditorDefaultsStore,
} from '@/stores/editorDefaults'
import { useToastStore } from '@/stores/toast'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiSelect from '@/ui/UiSelect.vue'
import UiStack from '@/ui/UiStack.vue'
import UiSwitchRow from '@/ui/UiSwitchRow.vue'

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

const autosaveOptions = computed<{ value: AutosaveSeconds; text: string }[]>(() =>
  AUTOSAVE_SECONDS.map((seconds) => ({ value: seconds, text: label(`每 ${seconds} 秒`, `Every ${seconds} s`) })),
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

function onAutosaveChange(text: string) {
  const value = Number(text) as AutosaveSeconds
  return editor.setAutosave(value)
}

function onSpellLanguageChange(value: string) {
  return editor.setSpellLanguage(value as SpellLanguage)
}

function toggleParagraphIndent() {
  return editor.setParagraphIndent(!editor.paragraphIndent)
}

function toggleSpellcheck() {
  return editor.setSpellcheck(!editor.spellcheck)
}
</script>

<template>
  <UiPanel
    heading-id="settings-editor-defaults"
    :title="label('編輯器預設', 'Editor defaults')"
    :subtitle="label('新專案的預設值，可在專案內覆寫', 'Defaults for new projects. Each project can override them')"
  >
    <div class="nl-editor-defaults__stack">
      <UiStack>
        <UiField :label="label('行高', 'Line height')" for="editor-line-height" :invalid="lineHeightInvalid">
          <UiInput
            id="editor-line-height"
            v-model="lineHeightText"
            type="number"
            :min="LINE_HEIGHT_RANGE.min"
            :max="LINE_HEIGHT_RANGE.max"
            :invalid="lineHeightInvalid"
            @change="commitLineHeight"
          />
        </UiField>

        <UiSwitchRow
          id="editor-paragraph-indent"
          :label="label('段落首行縮排', 'Paragraph first-line indent')"
          :model-value="editor.paragraphIndent"
          @update:model-value="toggleParagraphIndent"
        />

        <UiField :label="label('自動儲存', 'Autosave')" for="editor-autosave">
          <UiSelect id="editor-autosave" :model-value="String(editor.autosave)" @update:model-value="onAutosaveChange">
            <option v-for="option in autosaveOptions" :key="option.value" :value="option.value">
              {{ option.text }}
            </option>
          </UiSelect>
        </UiField>

        <UiSwitchRow
          id="editor-spellcheck"
          :label="label('啟用拼字檢查', 'Enable spell check')"
          :model-value="editor.spellcheck"
          @update:model-value="toggleSpellcheck"
        />

        <UiField :label="label('檢查語言', 'Spell check language')" for="editor-spell-language">
          <UiSelect id="editor-spell-language" :model-value="editor.spellLanguage" @update:model-value="onSpellLanguageChange">
            <option v-for="option in spellOptions" :key="option.value" :value="option.value">
              {{ option.text }}
            </option>
          </UiSelect>
        </UiField>
      </UiStack>
    </div>
    <template #foot>{{ label('尚未啟用', 'Not active yet') }}</template>
  </UiPanel>
</template>

<style scoped>
.nl-editor-defaults__stack { max-width: 360px; }
</style>
