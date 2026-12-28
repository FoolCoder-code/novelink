<script setup lang="ts">
import { FolderOpen } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { isIpcError } from '@/api/ipc'
import { changeGroup, groupPreview, joinGroup, leaveGroup, projectOpenElsewhere, type SameNames, type SameNamesFound } from '@/api/projectGroup'
import type { SessionInfo } from '@/api/session'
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

/** Groups the project could join or change to: the known ones whose folder is there, but not its own. */
const candidates = computed(() => registry.groups.filter((g) => !g.missing && g.id !== info.value?.groupId))
const chosen = ref('')
/** The chosen group, else the first one, so the list always shows the group the button acts on. */
const pickedGroup = computed(() => candidates.value.find((g) => g.path === chosen.value) ?? candidates.value[0] ?? null)
const picked = computed({
  get: () => pickedGroup.value?.path ?? '',
  set: (path: string) => {
    chosen.value = path
  },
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
  if (error.code === 'handleClash') return label(`群組裡已有相同的代號：${error.message}。請先改掉這些代號。`, `The group already has these handles: ${error.message}. Change them first.`)
  if (error.code === 'notGroup') return label('那個資料夾裡沒有群組。', 'That folder holds no group.')
  if (error.code === 'alreadyGrouped') return label('這個專案已在群組中。', 'This project is already in a group.')
  if (error.code === 'holdsGroupData') return label('這個專案已經有這個群組的資料，可能是之前退出過它，所以不能再加入。要回到這個群組，請還原退出前的備份。', 'This project already holds this group’s data, perhaps because it left the group before, so it cannot join it again. To go back to the group, restore the backup made before leaving.')
  if (error.code === 'moveInProgress') return label('有條目正在專案與群組之間移動，請重新開啟專案讓它完成後再試。', 'An entry is still moving between the project and the group. Open the project again to finish it, then try again.')
  if (error.code === 'relationClash') return label('專案有一條關係與群組的關係完全相同，請先刪掉其中一條。', 'A relation of the project is the same as one of the group’s. Delete one of them first.')
  if (error.code === 'aliasClash') return label('群組的關係裡有與專案加的相同的稱呼，請先改掉其中一個。', 'A name that the project added to a group relation is also in the group. Change one of them first.')
  if (error.code === 'calendarClash') return calendarRefusal(error.message)
  if (error.code === 'sameGroup') return label('專案已在這個群組中。', 'The project is already in this group.')
  return null
}

interface Question {
  title: string
  text: string
  confirmLabel: string
}

function calendarRefusal(names: string): string {
  return label(`群組裡已有同名的曆法：${names}。曆法名稱不能重複，設定相同的才能合併，請先改名。`, `The group already has calendars named ${names}. Calendar names must be unique, and only one with the same settings can merge. Rename it first.`)
}

/** The same-name question: what is found twice, and what each answer does. */
function sameNamesText(found: SameNamesFound, group: string, question: Question): string {
  const zh = [found.types.length ? `類型：${found.types.join('、')}` : '', found.calendars.length ? `曆法：${found.calendars.map((c) => c.name).join('、')}` : ''].filter(Boolean).join('；')
  const en = [found.types.length ? `types ${found.types.join(', ')}` : '', found.calendars.length ? `calendars ${found.calendars.map((c) => c.name).join(', ')}` : ''].filter(Boolean).join('; ')
  const calendars = found.calendars.length > 0
  const types = found.types.length > 0
  return label(
    [
      `「${group}」也有同名的${zh}。`,
      types ? '合併：專案的條目改用群組的類型，形狀與顏色也用群組的。設定不同的欄位保留為專案的欄位，與群組欄位同名時名稱加上「（本專案）」。' : '',
      calendars ? '合併：同名的曆法併入群組的那份，事件與泳道改用它。' : '',
      types ? `兩份都留：專案的類型留在群組的旁邊${calendars ? '；同名的曆法不能兩份都留' : ''}。` : '兩份都留：同名的曆法不能兩份都留。',
    ].filter(Boolean).join('\n'),
    [
      `"${group}" has the same names: ${en}.`,
      types ? 'Merge: the project’s entries take the group’s types, with the group’s shape and color. A field whose settings differ stays the project’s, with 「（本專案）」 added when a group field has its name.' : '',
      calendars ? 'Merge: a calendar of the same name merges into the group’s, and events and lanes use it.' : '',
      types ? `Keep both: the project’s types stay beside the group’s${calendars ? '; calendars of the same name cannot both stay' : ''}.` : 'Keep both: calendars of the same name cannot both stay.',
    ].filter(Boolean).join('\n'),
  ) + `\n${question.text}`
}

/** Asks once. With a target group that shares names with the project, asks how to handle them instead. Resolves
 * how same names are handled, or null when cancelled or refused. */
async function askFor(question: Question, target?: { name: string; path: string }): Promise<SameNames | null> {
  if (target) {
    let found: SameNamesFound
    busy.value = true
    try {
      found = await groupPreview(target.path)
    } catch (error) {
      const refused = refusal(error)
      if (refused) toast.push(refused, 'error')
      else toast.pushError(error)
      return null
    } finally {
      busy.value = false
    }
    const differing = found.calendars.filter((c) => !c.sameSettings).map((c) => c.name)
    if (differing.length > 0) {
      toast.push(calendarRefusal(differing.join('、')), 'error')
      return null
    }
    if (found.types.length > 0 || found.calendars.length > 0) {
      const picked = await confirm.choose({
        title: question.title,
        text: sameNamesText(found, target.name, question),
        choices: [
          { value: 'merge', label: found.types.length > 0 ? label('合併到群組的類型', 'Merge into the group’s types') : label('合併到群組的曆法', 'Merge into the group’s calendars') },
          { value: 'keep', label: label('兩份都留', 'Keep both'), disabled: found.calendars.length > 0 },
        ],
      })
      return picked === 'merge' || picked === 'keep' ? picked : null
    }
  }
  return (await confirm.ask({ ...question, danger: true })) ? 'keep' : null
}

/** Asks, then runs the change and reloads what the open file shows. Other pages would reload over their unsaved
 * edits, so those stop it first. */
async function changeMembership(question: Question, run: (mode: SameNames) => Promise<SessionInfo>, done: string, target?: { name: string; path: string }) {
  if (useDirtyStore().isDirty) {
    toast.push(label('有未儲存的變更，請先儲存或捨棄。', 'Save or discard the open changes first.'), 'info')
    return
  }
  const mode = await askFor(question, target)
  if (!mode) return
  busy.value = true
  try {
    session.info = await run(mode)
    await Promise.all([useUndoStore().refresh(), registry.load()])
    chosen.value = ''
    toast.push(done, 'success')
  } catch (error) {
    const refused = refusal(error)
    if (refused) toast.push(refused, 'error')
    else toast.pushError(error)
  } finally {
    busy.value = false
  }
}

const backupNote = computed(() => label('會先備份專案檔，這份備份不會被自動備份擠掉；復原紀錄會清空。', 'The project file is backed up first, and automatic backups never push that copy out. The undo history is cleared.'))

function leave() {
  const name = shownGroupName.value
  return changeMembership(
    {
      title: label(`退出群組「${name}」？`, `Leave the group "${name}"?`),
      text: label(
        `群組的條目、類型、曆法與時間軸會複製進這個專案，你的覆寫保留在複本裡。之後兩邊各自獨立，群組之後的變更不會再出現在這裡；群組本身不會變動。${backupNote.value}`,
        `The group’s entries, types, calendars and timeline are copied into this project, with your overrides kept in the copies. After that the two are independent: later changes in the group no longer reach this project, and the group itself does not change. ${backupNote.value}`,
      ),
      confirmLabel: label('退出群組', 'Leave group'),
    },
    leaveGroup,
    label(`已退出群組「${name}」`, `Left the group "${name}"`),
  )
}

function join() {
  const target = pickedGroup.value
  if (!target) return
  return changeMembership(
    {
      title: label(`加入群組「${target.name}」？`, `Join the group "${target.name}"?`),
      text: label(
        `這個專案會讀取群組的條目、類型、曆法與時間軸，並可逐欄覆寫；專案自己的條目都會保留。${backupNote.value}`,
        `This project reads the group’s entries, types, calendars and timeline, and can override them field by field. The project’s own entries all stay. ${backupNote.value}`,
      ),
      confirmLabel: label('加入群組', 'Join group'),
    },
    (mode) => joinGroup(target.path, mode),
    label(`已加入群組「${target.name}」`, `Joined the group "${target.name}"`),
    target,
  )
}

function change() {
  const target = pickedGroup.value
  if (!target) return
  const name = shownGroupName.value
  return changeMembership(
    {
      title: label(`從「${name}」換到「${target.name}」？`, `Change from "${name}" to "${target.name}"?`),
      text: label(
        `先退出「${name}」：它的資料複製進這個專案，之後各自獨立。再加入「${target.name}」。任一步失敗時，專案維持原樣。${backupNote.value}`,
        `First the project leaves "${name}": its data is copied into this project, and after that the two are independent. Then it joins "${target.name}". If a step fails, the project stays as it was. ${backupNote.value}`,
      ),
      confirmLabel: label('更換群組', 'Change group'),
    },
    (mode) => changeGroup(target.path, mode),
    label(`已換到群組「${target.name}」`, `Changed to the group "${target.name}"`),
    target,
  )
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
        <dl v-if="info?.groupId" class="nl-location__facts">
          <div class="nl-location__fact">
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
          :aria-disabled="locked ? 'true' : undefined"
          :inert="locked || undefined"
        >
          <template v-if="candidates.length > 0">
            <select id="location-group-pick" v-model="picked" class="nl-input nl-location__pick" :aria-label="label('選擇群組', 'Choose a group')" :disabled="locked">
              <option v-for="g in candidates" :key="g.id" :value="g.path">{{ g.name }}</option>
            </select>
            <button v-if="info?.groupId" type="button" class="nl-btn nl-btn--secondary nl-location__change" :disabled="locked" @click="change">
              {{ label('更換群組', 'Change group') }}
            </button>
            <button v-else type="button" class="nl-btn nl-btn--secondary nl-location__join" :disabled="locked" @click="join">
              {{ label('加入群組', 'Join group') }}
            </button>
          </template>
          <button v-if="info?.groupId" type="button" class="nl-btn nl-btn--secondary nl-location__leave" :disabled="locked" @click="leave">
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
  align-items: center;
  gap: 8px;
}

.nl-location__pick { width: auto; min-width: 160px; }

.nl-location__path {
  margin: 0;
  overflow-wrap: anywhere;
}

.nl-location__open { gap: 6px; }
</style>
