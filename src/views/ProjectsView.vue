<script setup lang="ts">
import { compareNames, nameFinder } from '@/utils/names'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowUpDown, ChevronDown, Columns2, FolderOpen, List, ListFilter } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import GroupHeader from '@/components/projects/GroupHeader.vue'
import NewProjectDialog from '@/components/projects/NewProjectDialog.vue'
import FolderMenu, { type FolderMenuSection } from '@/components/projects/FolderMenu.vue'
import FolderToggle from '@/components/projects/FolderToggle.vue'
import MissingNote from '@/components/projects/MissingNote.vue'
import ProjectCollection from '@/components/projects/ProjectCollection.vue'
import StatusDot from '@/components/projects/StatusDot.vue'
import { pickFolder } from '@/api/dialog'
import { checkFolder, scanFolder, type GroupRecord, type ProjectRecord, type ScanReport } from '@/api/registry'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useRegistryStore } from '@/stores/registry'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'

const registry = useRegistryStore()
const confirm = useConfirmStore()
const session = useSessionStore()
const toast = useToastStore()
const router = useRouter()
const label = useLabel()

const query = ref('')
const grouped = ref(true)
const sort = ref<'recent' | 'name'>('recent')
const viewMode = ref<'cards' | 'list'>('cards')
// Which folder boxes are open, by id. A box not listed takes its default: open, except the archive.
const boxOpen = ref<Record<string, boolean>>({})
const isOpen = (id: string, fallback = true) => boxOpen.value[id] ?? fallback
const toggleBox = (id: string, fallback = true) => {
  boxOpen.value[id] = !isOpen(id, fallback)
}
const dialogOpen = ref(false)
const newInGroup = ref('')
const looseMenu = computed<FolderMenuSection[]>(() => [
  { id: 'project', label: label('專案', 'Project'), items: [{ key: 'create', label: label('新增專案', 'New project') }] },
])
function openNew(groupId = '') {
  newInGroup.value = groupId
  dialogOpen.value = true
}
const scanning = ref(false)
function notNovelink(): string {
  return label('這個資料夾沒有 Novelink 專案或群組', 'This folder has no Novelink project or group')
}
const groupRoutes = { db: '/group/db', timeline: '/group/timeline', settings: '/group/settings' } as const

async function run(task: () => Promise<void>) {
  try {
    await task()
  } catch (e) {
    toast.pushError(e)
  }
}

// Registry mutations report failures on registry.error instead of throwing.
function reportRegistryError(): boolean {
  if (!registry.error) return false
  toast.push(registry.error)
  return true
}

function scanSummary(report: ScanReport): { text: string; kind: 'success' | 'info' } {
  const found = [...report.projects, ...report.groups]
  const newCount = found.filter((item) => item.isNew).length
  const sentences = [
    found.length
      ? label(
          `找到 ${report.projects.length} 個專案、${report.groups.length} 個群組（新加入 ${newCount} 個）。`,
          `Found ${report.projects.length} projects and ${report.groups.length} groups (${newCount} new).`,
        )
      : label('沒有找到 Novelink 專案或群組。', 'No Novelink projects or groups found.'),
  ]
  if (report.skipped || report.errors) {
    sentences.push(label(`略過 ${report.skipped} 個，無法讀取 ${report.errors} 個。`, `Skipped ${report.skipped}, unreadable ${report.errors}.`))
  }
  if (report.truncated) sentences.push(label('已達搜尋上限，結果可能不完整。', 'Search limit reached; results may be incomplete.'))
  return { text: sentences.join(' '), kind: found.length ? 'success' : 'info' }
}

async function searchSubfolders() {
  try {
    const folder = await pickFolder(label('搜尋子目錄', 'Search subdirectory'))
    if (!folder) return
    scanning.value = true
    const report = await scanFolder(folder)
    await registry.load()
    if (reportRegistryError()) return
    const summary = scanSummary(report)
    toast.push(summary.text, summary.kind)
  } catch (e) {
    toast.pushError(e)
  } finally {
    scanning.value = false
  }
}

async function openProjectCard(p: ProjectRecord) {
  if (p.missing) return
  await run(async () => {
    if (await session.openProject(p.path)) await router.push('/overview')
  })
}

async function openFolder() {
  await run(async () => {
    const folder = await pickFolder(label('開啟資料夾', 'Open folder'))
    if (!folder) return
    const check = await checkFolder(folder)
    if (!check.hasDatabase) {
      toast.push(notNovelink())
      return
    }
    if (check.kind === 'group') {
      if (await session.openGroup(folder)) await router.push('/group/overview')
      return
    }
    if (await session.openProject(folder)) await router.push('/overview')
  })
}

async function locate(p: ProjectRecord) {
  await run(async () => {
    const folder = await pickFolder(label('重新定位專案', 'Locate project'))
    if (!folder) return
    const check = await checkFolder(folder)
    if (!check.hasDatabase) {
      toast.push(notNovelink())
      return
    }
    if (check.kind !== 'project' || check.id !== p.id) {
      toast.push(label(`這個資料夾不是「${p.name}」`, `This folder is not "${p.name}"`))
      return
    }
    if (await session.openProject(folder)) await router.push('/overview')
  })
}

async function toggleArchive(p: ProjectRecord) {
  await registry.archive(p.id, !p.archived)
  reportRegistryError()
}

async function forget(p: ProjectRecord) {
  await registry.forgetProject(p.id)
  reportRegistryError()
}

async function openGroup(group: GroupRecord, target: keyof typeof groupRoutes) {
  await run(async () => {
    if (await session.openGroup(group.path)) await router.push(groupRoutes[target])
  })
}

async function locateGroup(group: GroupRecord) {
  await run(async () => {
    const folder = await pickFolder(label('重新定位群組', 'Locate group'))
    if (!folder) return
    const check = await checkFolder(folder)
    if (!check.hasDatabase) {
      toast.push(notNovelink())
      return
    }
    if (check.kind !== 'group' || check.id !== group.id) {
      toast.push(label(`這個資料夾不是「${group.name}」`, `This folder is not "${group.name}"`))
      return
    }
    if (await session.openGroup(folder)) await router.push('/group/overview')
  })
}

async function forgetGroup(group: GroupRecord) {
  await registry.forgetGroup(group.id)
  reportRegistryError()
}

async function deleteGroup(group: GroupRecord) {
  const confirmed = await confirm.ask({
    title: label('刪除群組', 'Delete group'),
    text: label(
      `群組資料夾會被刪除，成員專案保留並變成未分組。請輸入群組名稱「${group.name}」確認。`,
      `The group folder will be deleted. Member projects are kept and become ungrouped. Type the group name "${group.name}" to confirm.`,
    ),
    confirmLabel: label('刪除群組', 'Delete group'),
    danger: true,
    requireText: group.name,
  })
  if (confirmed) await registry.deleteGroup(group.id)
}

async function onCreated(kind: 'project' | 'group') {
  dialogOpen.value = false
  // A new project is there to be written in. A group is there to be chosen by projects.
  if (kind === 'project') return void (await router.push('/overview'))
  await registry.load()
  reportRegistryError()
}

// Focus and visibility changes can fire in bursts; wait for a quiet period before reloading.
const REFRESH_DEBOUNCE_MS = 500
let refreshTimer: ReturnType<typeof setTimeout> | undefined

// Skips while a scan or another list load is running, so the list never reloads over itself.
function reloadRegistry() {
  if (scanning.value || registry.loading) return
  void registry.load().then(reportRegistryError)
}

function scheduleReload() {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(reloadRegistry, REFRESH_DEBOUNCE_MS)
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') scheduleReload()
}

onMounted(() => {
  void registry.load().then(reportRegistryError)
  window.addEventListener('focus', scheduleReload)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  clearTimeout(refreshTimer)
  window.removeEventListener('focus', scheduleReload)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})

function visible(list: ProjectRecord[]): ProjectRecord[] {
  const found = nameFinder(query.value)
  return list.filter((p) => found(p.name)).sort((a, b) =>
    sort.value === 'name'
      ? compareNames(a.name, b.name)
      : b.lastOpened - a.lastOpened,
  )
}

const active = computed(() => visible(registry.projects.filter((p) => !p.archived)))
const archived = computed(() => visible(registry.projects.filter((p) => p.archived)))

const knownGroupIds = computed(() => new Set(registry.groups.map((g) => g.id)))
const ungrouped = computed(() =>
  active.value.filter((p) => !p.groupId || !knownGroupIds.value.has(p.groupId)),
)
// Projects outside any group box: the ungrouped ones, or all of them when grouping is off.
const loose = computed(() => (grouped.value ? ungrouped.value : active.value))
const looseId = computed(() => (grouped.value ? 'pv-ungrouped' : 'pv-all'))
const groupSections = computed(() =>
  registry.groups
    .map((group) => ({
      group,
      projects: active.value.filter((p) => p.groupId === group.id),
    }))
    .filter((s) => !query.value.trim() || s.projects.length > 0),
)

// A group is in use when it is the open session, or when the open project belongs to it.
// Every collection gets the same view, the open project, and the four project actions.
const collectionProps = computed(() => ({ view: viewMode.value, currentId: session.info?.id ?? null }))
const collectionEvents = { open: openProjectCard, toggleArchive, forget, locate }

function isGroupCurrent(group: GroupRecord): boolean {
  const info = session.info
  if (!info) return false
  return info.kind === 'group' ? info.id === group.id : info.groupId === group.id
}
</script>

<template>
  <section class="pv">
    <div class="pv__head">
      <h1 class="pv__title">{{ label('專案', 'Projects') }}</h1>
      <div class="pv__buttons">
        <button type="button" class="nl-btn nl-btn--secondary" @click="openFolder">{{ label('開啟資料夾', 'Open folder') }}</button>
        <button type="button" class="nl-btn nl-btn--secondary" :disabled="scanning" @click="searchSubfolders">
          {{ scanning ? label('搜尋中…', 'Searching…') : label('搜尋子目錄', 'Search (sub)directory') }}
        </button>
        <button type="button" class="nl-btn nl-btn--primary" @click="openNew()">{{ label('新增專案', 'New') }}</button>
      </div>
    </div>

    <div class="pv__bar">
      <div class="pv__find">
        <input
          v-model="query"
          type="search"
          class="nl-input pv__search"
          :placeholder="label('搜尋專案', 'Search projects')"
          :aria-label="label('搜尋專案', 'Search projects')"
        />
        <ul class="pv__legend" :aria-label="label('狀態圖例', 'Status legend')">
          <li class="pv__legend-item"><StatusDot status="open" />{{ label('使用中', 'In use') }}</li>
          <li class="pv__legend-item"><StatusDot status="closed" />{{ label('未開啟', 'Not open') }}</li>
          <li class="pv__legend-item"><StatusDot status="missing" />{{ label('找不到', 'Missing') }}</li>
        </ul>
      </div>
      <div class="nl-vb" role="toolbar" :aria-label="label('檢視', 'View options')">
        <button type="button" class="nl-vb__menu" aria-haspopup="menu" @click="grouped = !grouped">
          <ListFilter class="pv__menu-icon" aria-hidden="true" />
          {{ grouped ? label('分組：群組', 'Group: by group') : label('分組：無', 'Group: none') }}
          <ChevronDown class="pv__menu-icon" aria-hidden="true" />
        </button>
        <button type="button" class="nl-vb__menu" aria-haspopup="menu" @click="sort = sort === 'recent' ? 'name' : 'recent'">
          <ArrowUpDown class="pv__menu-icon" aria-hidden="true" />
          {{ sort === 'recent' ? label('排序：最近開啟', 'Sort: last opened') : label('排序：名稱', 'Sort: name') }}
          <ChevronDown class="pv__menu-icon" aria-hidden="true" />
        </button>
        <div class="nl-seg" role="radiogroup" :aria-label="label('檢視方式', 'View mode')">
          <button
            type="button"
            role="radio"
            class="nl-seg__item"
            :aria-label="label('卡片', 'Cards')"
            :aria-checked="viewMode === 'cards'"
            @click="viewMode = 'cards'"
          >
            <Columns2 aria-hidden="true" />
          </button>
          <button
            type="button"
            role="radio"
            class="nl-seg__item"
            :aria-label="label('清單', 'List')"
            :aria-checked="viewMode === 'list'"
            @click="viewMode = 'list'"
          >
            <List aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>

    <p v-if="!registry.loading && registry.projects.length === 0 && registry.groups.length === 0" class="pv__empty">
      {{ label('尚無專案。請按「新增專案」或「開啟資料夾」開始。', 'No projects yet. Use "New" or "Open folder" to start.') }}
    </p>

    <template v-else>
      <div class="pv__boxes">
        <section
          v-for="s in grouped ? groupSections : []"
          :key="s.group.id"
          class="nl-folder-box"
          :aria-label="s.group.name"
        >
          <GroupHeader
            :group="s.group"
            :count="s.projects.length"
            :open="isGroupCurrent(s.group)"
            tabbed
            :expanded="isOpen(s.group.id)"
            :controls="`pv-box-${s.group.id}`"
            @toggle="toggleBox(s.group.id)"
            @create="openNew(s.group.id)"
            @navigate="(target) => openGroup(s.group, target)"
            @locate="locateGroup"
            @forget="forgetGroup"
            @delete="deleteGroup"
          />
          <div v-if="isOpen(s.group.id) && s.group.missing" class="pv__missing">
            <MissingNote :path="s.group.path" />
          </div>
          <ProjectCollection
            v-if="isOpen(s.group.id)"
            :id="`pv-box-${s.group.id}`"
            :projects="s.projects"
            v-bind="collectionProps"
            v-on="collectionEvents"
          />
        </section>

        <section class="nl-folder-box" :aria-labelledby="looseId">
          <header class="nl-folder-head">
            <div class="nl-folder-tab">
              <FolderToggle :open="isOpen(looseId)" :controls="`pv-box-${looseId}`" @toggle="toggleBox(looseId)" />
              <FolderOpen class="pv__folder" aria-hidden="true" />
              <h2 :id="looseId" class="pv__h2">{{ grouped ? label('未分組', 'Ungrouped') : label('全部專案', 'All projects') }}</h2>
              <span class="pv__count">{{ label(`${loose.length} 專案`, `${loose.length} projects`) }}</span>
            </div>
            <nav class="nl-folder-actions" :aria-label="label('專案動作', 'Project actions')">
              <FolderMenu
                :label="label('更多動作', 'More actions')"
                :sections="looseMenu"
                @select="openNew()"
              />
            </nav>
          </header>
          <ProjectCollection
            v-if="isOpen(looseId)"
            :id="`pv-box-${looseId}`"
            :projects="loose"
            v-bind="collectionProps"
            v-on="collectionEvents"
          />
        </section>

        <section class="nl-folder-box" :aria-labelledby="'pv-archive'">
          <header class="nl-folder-head">
            <div class="nl-folder-tab">
              <FolderToggle :open="isOpen('archived', false)" controls="pv-archived" @toggle="toggleBox('archived', false)" />
              <h2 id="pv-archive" class="pv__h2">{{ label('封存', 'Archived') }}</h2>
              <span class="pv__count">{{ archived.length }}</span>
            </div>
          </header>
          <ProjectCollection
            v-if="isOpen('archived', false)"
            id="pv-archived"
            :projects="archived"
            v-bind="collectionProps"
            v-on="collectionEvents"
          />
        </section>
      </div>
    </template>

    <NewProjectDialog
      :open="dialogOpen"
      :groups="registry.groups"
      :group-id="newInGroup"
      @close="dialogOpen = false"
      @created="onCreated"
    />
  </section>
</template>

<style scoped>
.pv {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 100%;
  padding: var(--space-6) var(--space-8) var(--space-8);
  box-sizing: border-box;
}

.pv__head,
.pv__buttons,
.pv__bar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.pv__head { justify-content: space-between; flex-wrap: wrap; }
.pv__buttons { flex-wrap: wrap; }
.pv__buttons .nl-btn { flex: none; white-space: nowrap; }
.pv__title { margin: 0; font-size: 24px; line-height: 32px; font-weight: 600; }
.pv__bar { flex-wrap: wrap; justify-content: space-between; }
.pv__search { width: 280px; }

.pv__find {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3) var(--space-4);
  min-width: 0;
}

.pv__legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
}

.pv__legend-item { display: inline-flex; align-items: center; gap: var(--space-1); white-space: nowrap; }

.pv__h2 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
.pv__count { color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; }

/* Two boxes a row when the window allows, never wider than half; one column when it is narrow. */
.pv__boxes {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, max(420px, calc((100% - 24px) / 2))), 1fr));
  align-items: start;
  gap: 40px 24px;
  margin: var(--space-6) 0;
}
.pv__missing { margin-top: 12px; }
.pv__folder { flex: none; width: 16px; height: 16px; color: var(--ink-muted); }

.pv__menu-icon { flex: none; width: 12px; height: 12px; color: var(--ink-muted); }


.pv__empty { color: var(--ink-muted); font-size: 14px; }
</style>
