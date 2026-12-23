<script setup lang="ts">
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'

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
  <SettingsCard heading-id="settings-log" :title="label('日誌檔', 'Log file')">
    <p class="nl-developer__path">{{ logPath }}</p>
    <div>
      <button type="button" class="nl-btn nl-btn--secondary" @click="copyPath">
        {{ label('複製路徑', 'Copy path') }}
      </button>
    </div>
  </SettingsCard>
</template>

<style scoped>
.nl-developer__path {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  color: var(--ink);
  word-break: break-all;
}
</style>
