<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import { EDITOR_FONT_SIZES, type EditorFontSizeKey, useEditorFontSizeStore } from '@/stores/editorFontSize'
import UiChoice from '@/ui/UiChoice.vue'
import UiPanel from '@/ui/UiPanel.vue'

const editorFont = useEditorFontSizeStore()
const label = useLabel()

const names = computed<Record<EditorFontSizeKey, string>>(() => ({
  small: label('小', 'Small'),
  medium: label('中', 'Medium'),
  large: label('大', 'Large'),
  extraLarge: label('特大', 'Extra large'),
}))
const options = computed(() => EDITOR_FONT_SIZES.map((step) => ({ value: step.key, size: step.size, name: names.value[step.key] })))
</script>

<template>
  <UiPanel heading-id="settings-editor-font-size" :title="label('編輯器字體大小', 'Editor font size')">
    <p id="settings-editor-font-note" class="nl-editor-font__note">
      {{ label('寫作頁與專注模式的散文，專注模式另加 2px', 'Prose on the write page and in focus mode; focus adds 2px') }}
    </p>
    <UiChoice
      :model-value="editorFont.choice"
      :options="options.map((option) => ({ value: option.value, label: option.name, nameId: `editor-font-size-${option.value}` }))"
      labelledby="settings-editor-font-size"
      describedby="settings-editor-font-note"
      @update:model-value="editorFont.choice = $event as EditorFontSizeKey"
    >
      <template #option="{ option }">
        <span class="nl-editor-font__head">
          <span :id="option.nameId" class="nl-editor-font__name">{{ option.label }}</span>
          <span class="nl-editor-font__px">{{ options.find((o) => o.value === option.value)?.size }}px</span>
        </span>
        <span class="nl-editor-font__sample" :style="{ fontSize: `${options.find((o) => o.value === option.value)?.size}px` }">
          {{ label('林默把外套拉到下巴，沒有回頭。', 'Lin Mo pulled his coat up to his chin.') }}
        </span>
      </template>
    </UiChoice>
  </UiPanel>
</template>

<style scoped>
.nl-editor-font__note { margin: 0 0 var(--cat-space-3); color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.nl-editor-font__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--cat-space-2); width: 100%; }
.nl-editor-font__px { font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }
.nl-editor-font__sample { overflow-wrap: anywhere; font-weight: 400; }
</style>
