<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { isIpcError } from '@/api/ipc'
import { forgetRegistryProject } from '@/api/registry'
import { trashProject } from '@/api/projectFolder'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { projectSettingsNav } from './projectSettingsNav'

const label = useLabel()
const router = useRouter()
const session = useSessionStore()
const confirm = useConfirmStore()
const toast = useToastStore()

const navTitle = computed(() => label('專案設定', 'Project'))
const title = computed(() => label('專案設定 · 危險區', 'Project settings · Danger zone'))
const items = computed(() => projectSettingsNav(label))
const name = computed(() => session.info?.name ?? '')

/** Why the backend refused to move the folder, in the current language. Other errors keep their text. */
function trashRefusal(error: unknown): string | null {
  if (!isIpcError(error)) return null
  if (error.code === 'projectInUse') return label('這個專案也開在另一個視窗，請先關閉。', 'This project is open in another window. Close it first.')
  if (error.code === 'projectFolderHasOtherFiles') return label('專案資料夾裡還有其他檔案，為保護資料不移動。請手動移動或刪除。', 'The project folder holds other files, so it is not moved. Move or delete it by hand.')
  if (error.code === 'projectFolderNested') return label('專案資料夾內還有其他專案或群組，為保護資料不移動。', 'The project folder holds another project or group, so it is not moved.')
  if (error.code === 'notProject') return label('專案資料夾是符號連結，不移動。', 'The project folder is a symlink, so it is not moved.')
  if (error.code === 'trashFailed') return label(`無法移到垃圾桶，資料夾沒有變動：${error.message}`, `Could not move it to the trash. The folder is unchanged: ${error.message}`)
  return null
}

async function forget() {
  const id = session.info?.id
  if (!id) return
  const confirmed = await confirm.ask({
    title: label('從清單移除', 'Remove from list'),
    text: label('專案會關閉並從專案清單移除。資料夾留在磁碟上，之後可以從資料夾重新加入。', 'The project closes and leaves the project list. Its folder stays on disk, and you can add it again from the folder.'),
    confirmLabel: label('從清單移除', 'Remove from list'),
    danger: false,
  })
  if (!confirmed) return
  try {
    if (!(await session.close())) return
    await forgetRegistryProject(id)
    await router.push('/projects')
  } catch (error) {
    toast.pushError(error)
  }
}

async function trash() {
  const confirmed = await confirm.ask({
    title: label('移到垃圾桶', 'Move to trash'),
    text: label(
      `專案會關閉，整個專案資料夾 ${session.info?.path ?? ''} 移到系統垃圾桶，可以從垃圾桶還原。請輸入專案名稱「${name.value}」確認。`,
      `The project closes and its whole folder, ${session.info?.path ?? ''}, goes to the system trash, where you can restore it. Type the project name "${name.value}" to confirm.`,
    ),
    confirmLabel: label('移到垃圾桶', 'Move to trash'),
    danger: true,
    requireText: name.value,
  })
  if (!confirmed) return
  try {
    await trashProject()
    session.info = null
    await router.push('/projects')
  } catch (error) {
    const refused = trashRefusal(error)
    if (refused) toast.push(refused, 'error')
    else toast.pushError(error)
    // A failed move happens after the project closed; a refusal happens before.
    await session.hydrate()
    if (!session.hasSession) await router.push('/projects')
  }
}
</script>

<template>
  <SettingsLayout :nav-title="navTitle" :title="title" :items="items" current="danger">
    <div class="nl-danger">
      <SettingsCard heading-id="danger-forget-title" :title="label('從清單移除', 'Remove from list')">
        <p class="nl-help">{{ label('資料夾留在磁碟上。', 'The folder stays on disk.') }}</p>
        <div>
          <button type="button" class="nl-btn nl-btn--secondary nl-danger__forget" @click="forget">
            {{ label('從清單移除', 'Remove from list') }}
          </button>
        </div>
      </SettingsCard>

      <SettingsCard heading-id="danger-trash-title" :title="label('移到垃圾桶', 'Move to trash')">
        <p class="nl-help">{{ label('整個專案資料夾移到系統垃圾桶。', 'The whole project folder goes to the system trash.') }}</p>
        <div>
          <button type="button" class="nl-btn nl-btn--secondary nl-danger__trash" @click="trash">
            {{ label('移到垃圾桶', 'Move to trash') }}
          </button>
        </div>
      </SettingsCard>
    </div>
  </SettingsLayout>
</template>

<style scoped>
.nl-danger {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.nl-danger__trash { color: var(--danger); }
</style>
