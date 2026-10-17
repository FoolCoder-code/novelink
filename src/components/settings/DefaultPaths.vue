<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { pickFolder } from '@/api/dialog'
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
const followsProject = computed(() => settings.groupFollowsProject)

onMounted(() => settings.loadDefaultPaths())

async function browseProject() {
  const picked = await pickFolder('選擇專案資料夾')
  if (picked) await settings.setProjectFolder(picked)
}

async function browseGroup() {
  const picked = await pickFolder('選擇群組資料夾')
  if (picked) await settings.setGroupFolder(picked)
}

function toggleFollows() {
  return settings.setGroupFollowsProject(!settings.groupFollowsProject)
}
</script>

<template>
  <section class="nl-defaults" aria-labelledby="settings-paths">
    <h2 id="settings-paths" class="nl-defaults__heading">預設位置 Default locations</h2>

    <div class="nl-field">
      <label class="nl-label" for="default-project-folder">專案資料夾 Project folder</label>
      <div class="nl-defaults__row">
        <input
          id="default-project-folder"
          class="nl-input"
          type="text"
          readonly
          :value="settings.projectFolder"
        />
        <button type="button" class="nl-btn nl-btn--secondary" @click="browseProject">瀏覽 Browse</button>
      </div>
    </div>

    <div class="nl-field">
      <label class="nl-label" for="default-group-folder">群組資料夾 Group folder</label>
      <div class="nl-defaults__row">
        <input
          id="default-group-folder"
          class="nl-input"
          type="text"
          readonly
          :disabled="followsProject"
          :value="followsProject ? settings.projectFolder : settings.groupFolder"
        />
        <button
          type="button"
          class="nl-btn nl-btn--secondary"
          :disabled="followsProject"
          @click="browseGroup"
        >
          瀏覽 Browse
        </button>
      </div>
    </div>

    <div class="nl-switch">
      <label for="group-follows-project" class="nl-defaults__label">
        群組沿用專案資料夾 Group follows project folder
      </label>
      <button
        id="group-follows-project"
        type="button"
        role="switch"
        class="nl-switch__track"
        :aria-checked="followsProject"
        aria-describedby="group-follows-project-help"
        @click="toggleFollows"
      />
    </div>
    <p id="group-follows-project-help" class="nl-help nl-defaults__help">
      開啟時，群組預設位置與專案相同；關閉時使用群組自己的位置 On: the group default is the project folder. Off: the group's own folder is used
    </p>
  </section>
</template>

<style scoped>
.nl-defaults {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-top: 32px;
}

.nl-defaults__heading {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.nl-defaults__row {
  display: flex;
  gap: 8px;
}

.nl-defaults__row .nl-input {
  flex: 1;
  min-width: 0;
}

.nl-defaults__label {
  color: var(--ink);
  cursor: pointer;
}

.nl-defaults__help {
  margin: 8px 0 0;
}
</style>
