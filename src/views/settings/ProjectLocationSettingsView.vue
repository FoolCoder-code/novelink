<script setup lang="ts">
import { FolderOpen } from 'lucide-vue-next'
import { computed, onMounted } from 'vue'
import { openProjectFolder } from '@/api/projectFolder'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useLabel } from '@/i18n/label'
import { useRegistryStore } from '@/stores/registry'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { projectSettingsNav } from './projectSettingsNav'

const label = useLabel()
const session = useSessionStore()
const registry = useRegistryStore()
const toast = useToastStore()

const navTitle = computed(() => label('專案設定', 'Project'))
const title = computed(() => label('專案設定 · 群組與位置', 'Project settings · Group and location'))
const items = computed(() => projectSettingsNav(label))

const info = computed(() => session.info)
const groupName = computed(() => registry.groups.find((g) => g.id === info.value?.groupId)?.name ?? null)
/** What to say instead of the group, when there is no group to show. */
const groupNote = computed(() => {
  if (!info.value?.groupId) return label('未加入群組', 'Not in a group')
  if (info.value.groupStatus !== 'attached') return label('找不到群組檔案', 'Group file not found')
  return null
})

async function openFolder() {
  try {
    await openProjectFolder()
  } catch (error) {
    toast.pushError(error)
  }
}

onMounted(() => registry.load())
</script>

<template>
  <SettingsLayout :nav-title="navTitle" :title="title" :items="items" current="location">
    <div class="nl-location">
      <SettingsCard heading-id="location-group-title" :title="label('所屬群組', 'Group')">
        <dl class="nl-location__facts">
          <div v-if="info?.groupId" class="nl-location__fact">
            <dt>{{ label('群組', 'Group') }}</dt>
            <dd>{{ groupName ?? label('未命名群組', 'Untitled group') }}</dd>
          </div>
        </dl>
        <p v-if="groupNote" class="nl-help">{{ groupNote }}</p>
      </SettingsCard>

      <SettingsCard heading-id="location-folder-title" :title="label('專案資料夾', 'Project folder')">
        <p class="nl-location__path">{{ info?.path }}</p>
        <div>
          <button type="button" class="nl-btn nl-btn--secondary nl-location__open" @click="openFolder">
            <FolderOpen :size="16" aria-hidden="true" />{{ label('開啟資料夾', 'Open folder') }}
          </button>
        </div>
      </SettingsCard>
    </div>
  </SettingsLayout>
</template>

<style scoped>
.nl-location {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.nl-location__facts {
  display: grid;
  gap: 8px;
  margin: 0;
}

.nl-location__fact {
  display: grid;
  grid-template-columns: 120px 1fr;
  gap: 12px;
}

.nl-location__fact dt { color: var(--ink-muted); }
.nl-location__fact dd { margin: 0; }

.nl-location__path {
  margin: 0;
  overflow-wrap: anywhere;
}

.nl-location__open { gap: 6px; }
</style>
