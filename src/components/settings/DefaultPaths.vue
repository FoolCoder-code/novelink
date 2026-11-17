<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { pickFolder } from '@/api/dialog'
import { useLabel } from '@/i18n/label'
import { useSettingsStore } from '@/stores/settings'
import UiButton from '@/ui/UiButton.vue'
import UiField from '@/ui/UiField.vue'
import UiInput from '@/ui/UiInput.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiSwitchRow from '@/ui/UiSwitchRow.vue'

const settings = useSettingsStore()
const label = useLabel()
const followsProject = computed(() => settings.groupFollowsProject)

onMounted(() => settings.loadDefaultPaths())

async function browseProject() {
  const picked = await pickFolder(label('選擇專案資料夾', 'Choose project folder'))
  if (picked) await settings.setProjectFolder(picked)
}

async function browseGroup() {
  const picked = await pickFolder(label('選擇群組資料夾', 'Choose group folder'))
  if (picked) await settings.setGroupFolder(picked)
}

function toggleFollows() {
  return settings.setGroupFollowsProject(!settings.groupFollowsProject)
}
</script>

<template>
  <UiPanel
    class="nl-defaults"
    heading-id="settings-paths"
    :title="label('預設位置', 'Default locations')"
    :subtitle="label('新專案與群組的預設資料夾', 'Default folders for new projects and groups')"
  >
    <div class="nl-defaults__stack">
      <UiField :label="label('專案資料夾', 'Project folder')" for="default-project-folder">
        <div class="nl-defaults__row">
          <UiInput id="default-project-folder" type="text" readonly :model-value="settings.projectFolder" />
          <UiButton @click="browseProject">{{ label('瀏覽', 'Browse') }}</UiButton>
        </div>
      </UiField>

      <UiField :label="label('群組資料夾', 'Group folder')" for="default-group-folder">
        <div class="nl-defaults__row">
          <UiInput
            id="default-group-folder"
            type="text"
            readonly
            :disabled="followsProject"
            :model-value="followsProject ? settings.projectFolder : settings.groupFolder"
          />
          <UiButton :disabled="followsProject" @click="browseGroup">{{ label('瀏覽', 'Browse') }}</UiButton>
        </div>
      </UiField>

      <UiSwitchRow
        id="group-follows-project"
        :label="label('群組沿用專案資料夾', 'Group follows project folder')"
        :hint="label('開啟時，群組預設位置與專案相同；關閉時使用群組自己的位置', 'On: the group default is the project folder. Off: the group’s own folder is used')"
        :model-value="followsProject"
        @update:model-value="toggleFollows"
      />
    </div>
  </UiPanel>
</template>

<style scoped>
.nl-defaults__stack { display: flex; flex-direction: column; gap: var(--cat-space-3); }
.nl-defaults__row { display: flex; gap: var(--cat-space-2); }
</style>
