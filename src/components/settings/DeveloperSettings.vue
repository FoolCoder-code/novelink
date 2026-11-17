<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import UiButton from '@/ui/UiButton.vue'
import UiPanel from '@/ui/UiPanel.vue'

const LOG_PATH_WINDOWS = '%LOCALAPPDATA%\\app.novelink.desktop\\logs\\novelink.log'
const LOG_PATH_OTHER = '~/.local/share/app.novelink.desktop/logs/novelink.log'

const label = useLabel()
const toast = useToastStore()
const logPath = navigator.userAgent.includes('Windows') ? LOG_PATH_WINDOWS : LOG_PATH_OTHER

async function copyPath() {
  try {
    await navigator.clipboard.writeText(logPath)
    toast.push(label('已複製日誌路徑', 'Log path copied'), 'success')
  } catch (error) {
    toast.pushError(error, label('無法複製路徑', 'Could not copy the path'))
  }
}
</script>

<template>
  <UiPanel heading-id="settings-log" :title="label('日誌檔', 'Log file')">
    <div class="nl-developer">
      <p class="nl-developer__path">{{ logPath }}</p>
      <div>
        <UiButton @click="copyPath">{{ label('複製路徑', 'Copy path') }}</UiButton>
      </div>
    </div>
  </UiPanel>
</template>

<style scoped>
.nl-developer { display: flex; flex-direction: column; gap: var(--cat-space-3); }
.nl-developer__path { margin: 0; font: 400 var(--cat-text-sm) / 1.5 var(--cat-font-mono); word-break: break-all; }
</style>
