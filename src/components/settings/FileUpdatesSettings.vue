<script setup lang="ts">
import { computed } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useAppUpdateStore } from '@/stores/appUpdate'
import { useFileUpdatesStore } from '@/stores/fileUpdates'

const updates = useFileUpdatesStore()
const app = useAppUpdateStore()
const label = useLabel()

void updates.load()

function toggleAutoCheck() {
  return updates.setAutoCheck(!updates.autoCheck)
}

/** What the last check found. Failures show in the status bar, so they leave this line empty. */
const status = computed(() => {
  switch (app.state) {
    case 'checking':
      return label('正在檢查…', 'Checking…')
    case 'latest':
      return label('已是最新版', 'You have the latest version')
    case 'available':
      return label(`有新版 ${app.version}`, `Version ${app.version} is available`)
    case 'downloading':
      return app.progress === null
        ? label('正在下載…', 'Downloading…')
        : label(`正在下載 ${Math.round(app.progress * 100)}%`, `Downloading ${Math.round(app.progress * 100)}%`)
    case 'ready':
      return label(`新版 ${app.version} 已下載，重新啟動後安裝`, `Version ${app.version} is downloaded and installs on restart`)
    default:
      return ''
  }
})
</script>

<template>
  <SettingsCard heading-id="settings-updates" :title="label('更新', 'Updates')">
    <div class="nl-switch">
      <label for="updates-auto-check">
        {{ label('自動檢查更新', 'Check for updates automatically') }}
      </label>
      <button
        id="updates-auto-check"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="updates.autoCheck"
        @click="toggleAutoCheck"
      />
    </div>
    <div class="fu__row">
      <button
        v-if="app.state === 'ready'"
        id="updates-install"
        type="button"
        class="nl-btn nl-btn--primary"
        @click="app.install()"
      >
        {{ label('重新啟動並安裝', 'Restart and install') }}
      </button>
      <button
        v-else-if="app.state === 'available' || app.state === 'downloading'"
        id="updates-download"
        type="button"
        class="nl-btn nl-btn--primary"
        :disabled="app.state === 'downloading'"
        @click="app.download()"
      >
        {{ label(`下載 ${app.version}`, `Download ${app.version}`) }}
      </button>
      <button
        v-else
        id="updates-check"
        type="button"
        class="nl-btn nl-btn--secondary"
        :disabled="app.state === 'checking'"
        @click="app.lookFor(false)"
      >
        {{ label('檢查更新', 'Check for updates') }}
      </button>
      <span class="fu__status" role="status">{{ status }}</span>
    </div>
  </SettingsCard>
</template>

<style scoped>
.fu__row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}
.fu__status { color: var(--ink-muted); }
</style>
