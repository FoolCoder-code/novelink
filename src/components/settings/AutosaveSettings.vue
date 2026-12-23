<script setup lang="ts">
import { computed } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { AUTOSAVE, useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
const label = useLabel()

const options = computed(() =>
  AUTOSAVE.map((value) => {
    if (value === 'off') return { value, text: label('關閉', 'Off') }
    if (value === 'pause') return { value, text: label('停止輸入後立即儲存', 'As soon as you stop typing') }
    return { value, text: label(`每 ${value} 秒`, `Every ${value} s`) }
  }),
)

function onChange(event: Event) {
  return settings.setAutosave(options.value[(event.target as HTMLSelectElement).selectedIndex]!.value)
}
</script>

<template>
  <SettingsCard
    heading-id="settings-autosave"
    :title="label('自動儲存', 'Autosave')"
    :info="label('寫作頁的場景內容。關閉後按 Ctrl+S 或浮動島上的「儲存」才會存；換場景或離開時會先問你', 'The scene text on the writing page. When off, it is stored with Ctrl+S or Save on the island, and you are asked before you leave the scene')"
  >
    <select id="editor-autosave" class="nl-input nl-autosave__select" aria-labelledby="settings-autosave" aria-describedby="settings-autosave-info" @change="onChange">
      <option v-for="option in options" :key="option.value" :selected="option.value === settings.autosave">{{ option.text }}</option>
    </select>
  </SettingsCard>
</template>

<style scoped>
.nl-autosave__select { width: 280px; }
</style>
