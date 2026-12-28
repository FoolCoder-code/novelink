<script setup lang="ts">
import { FolderOpen } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { isIpcError } from '@/api/ipc'
import { leaveGroup, projectOpenElsewhere } from '@/api/projectGroup'
import { openProjectFolder } from '@/api/projectFolder'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useDirtyStore } from '@/stores/dirty'
import { useRegistryStore } from '@/stores/registry'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { useUndoStore } from '@/stores/undo'
import { projectSettingsNav } from './projectSettingsNav'

const label = useLabel()
const session = useSessionStore()
const registry = useRegistryStore()
const confirm = useConfirmStore()
const toast = useToastStore()

const navTitle = computed(() => label('專案設定', 'Project'))
const title = computed(() => label('專案設定 · 群組與位置', 'Project settings · Group and location'))
const items = computed(() => projectSettingsNav(label))

const info = computed(() => session.info)
const groupName = computed(() => registry.groups.find((g) => g.id === info.value?.groupId)?.name ?? null)
const shownGroupName = computed(() => groupName.value ?? label('未命名群組', 'Untitled group'))
/** What to say instead of the group, when there is no group to show. */
const groupNote = computed(() => {
  if (!info.value?.groupId) return label('未加入群組', 'Not in a group')
  if (info.value.groupStatus !== 'attached') return label('找不到群組檔案', 'Group file not found')
  return null
})

const openElsewhere = ref(false)
const busy = ref(false)
/** The group cannot change here: another window has the project, the group file is away, or a change is running. */
const locked = computed(() => openElsewhere.value || busy.value || (!!info.value?.groupId && info.value.groupStatus !== 'attached'))

async function openFolder() {
  try {
    await openProjectFolder()
  } catch (error) {
    toast.pushError(error)
  }
}

/** Why the backend refused, in the current language. Other errors keep their text. */
function refusal(error: unknown): string | null {
  if (!isIpcError(error)) return null
  if (error.code === 'projectInUse') return label('這個專案也開在另一個視窗，請先關閉。', 'This project is open in another window. Close it first.')
  if (error.code === 'groupUnavailable') return label('找不到群組檔案，無法退出群組。', 'The group file is not found, so the project cannot leave it.')
  return null
}

async function leave() {
  // Other pages would reload over their unsaved edits.
  if (useDirtyStore().isDirty) {
    toast.push(label('有未儲存的變更，請先儲存或捨棄。', 'Save or discard the open changes first.'), 'info')
    return
  }
  const name = shownGroupName.value
  const ok = await confirm.ask({
    title: label(`退出群組「${name}」？`, `Leave the group "${name}"?`),
    text: label(
      '群組的條目、類型、曆法、時間軸與事件連結會複製進這個專案，你的覆寫保留在複本裡。之後兩邊各自獨立，群組之後的變更不會再出現在這裡。會先備份專案檔；群組本身不會變動。復原紀錄會清空。',
      'The group’s entries, types, calendars, timeline and event links are copied into this project, with your overrides kept in the copies. After that the two are independent: later changes in the group no longer reach this project. The project file is backed up first, and the group itself does not change. The undo history is cleared.',
    ),
    confirmLabel: label('退出群組', 'Leave group'),
    danger: true,
  })
  if (!ok) return
  busy.value = true
  try {
    session.info = await leaveGroup()
    await Promise.all([useUndoStore().refresh(), registry.load()])
    toast.push(label(`已退出群組「${name}」`, `Left the group "${name}"`), 'success')
  } catch (error) {
    const refused = refusal(error)
    if (refused) toast.push(refused, 'error')
    else toast.pushError(error)
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  await registry.load()
  try {
    openElsewhere.value = await projectOpenElsewhere()
  } catch (error) {
    toast.pushError(error)
  }
})
</script>

<template>
  <SettingsLayout :nav-title="navTitle" :title="title" :items="items" current="location">
    <div class="nl-location">
      <SettingsCard heading-id="location-group-title" :title="label('所屬群組', 'Group')">
        <dl class="nl-location__facts">
          <div v-if="info?.groupId" class="nl-location__fact">
            <dt>{{ label('群組', 'Group') }}</dt>
            <dd>{{ shownGroupName }}</dd>
          </div>
        </dl>
        <p v-if="groupNote" class="nl-help">{{ groupNote }}</p>
        <p v-if="openElsewhere" class="nl-help">
          {{ label('這個專案也開在另一個視窗，關閉後才能變更群組。', 'This project is also open in another window. Close it to change the group.') }}
        </p>
        <div
          class="nl-location__membership"
          :class="{ 'nl-locked': locked }"
          :aria-disabled="locked ? 'true' : undefined"
          :inert="locked || undefined"
        >
          <button v-if="info?.groupId" type="button" class="nl-btn nl-btn--secondary nl-location__leave" @click="leave">
            {{ label('退出群組', 'Leave group') }}
          </button>
        </div>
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

.nl-location__membership {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.nl-location__path {
  margin: 0;
  overflow-wrap: anywhere;
}

.nl-location__open { gap: 6px; }
</style>
