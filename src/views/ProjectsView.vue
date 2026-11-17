<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import GroupHeader from '@/components/projects/GroupHeader.vue'
import NewProjectDialog from '@/components/projects/NewProjectDialog.vue'
import ProjectCard from '@/components/projects/ProjectCard.vue'
import { pickFolder } from '@/api/dialog'
import { checkFolder, scanFolder, type GroupRecord, type ProjectRecord, type ScanReport } from '@/api/registry'
import { useLabel } from '@/i18n/label'
import { useConfirmStore } from '@/stores/confirm'
import { useRegistryStore } from '@/stores/registry'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import UiButton from '@/ui/UiButton.vue'
import UiIcon from '@/ui/UiIcon.vue'
import UiInput from '@/ui/UiInput.vue'
import UiPage from '@/ui/UiPage.vue'
import UiPanel from '@/ui/UiPanel.vue'
import UiSelect from '@/ui/UiSelect.vue'
import UiStatusMark from '@/ui/UiStatusMark.vue'
import UiTabs from '@/ui/UiTabs.vue'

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
const archivedOpen = ref(false)
const dialogOpen = ref(false)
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

async function onCreated() {
  dialogOpen.value = false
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
  const q = query.value.trim().toLowerCase()
  const matched = q ? list.filter((p) => p.name.toLowerCase().includes(q)) : list
  return [...matched].sort((a, b) =>
    sort.value === 'name'
      ? a.name.localeCompare(b.name, 'zh-Hant')
      : b.lastOpened - a.lastOpened,
  )
}

const active = computed(() => visible(registry.projects.filter((p) => !p.archived)))
const archived = computed(() => visible(registry.projects.filter((p) => p.archived)))

const knownGroupIds = computed(() => new Set(registry.groups.map((g) => g.id)))
const ungrouped = computed(() =>
  active.value.filter((p) => !p.groupId || !knownGroupIds.value.has(p.groupId)),
)
const groupSections = computed(() =>
  registry.groups
    .map((group) => ({
      group,
      projects: active.value.filter((p) => p.groupId === group.id),
    }))
    .filter((s) => !query.value.trim() || s.projects.length > 0),
)

function isCurrent(p: ProjectRecord): boolean {
  return session.info?.id === p.id
}

// A group is in use when it is the open session, or when the open project belongs to it.
function isGroupCurrent(group: GroupRecord): boolean {
  const info = session.info
  if (!info) return false
  return info.kind === 'group' ? info.id === group.id : info.groupId === group.id
}
</script>

<template>
  <UiPage :title="label('專案', 'Projects')">
    <template #actions>
      <UiButton @click="openFolder">{{ label('開啟資料夾', 'Open folder') }}</UiButton>
      <UiButton :disabled="scanning" @click="searchSubfolders">
        {{ scanning ? label('搜尋中…', 'Searching…') : label('搜尋子目錄', 'Search (sub)directory') }}
      </UiButton>
      <UiButton variant="primary" @click="dialogOpen = true">{{ label('新增專案', 'New') }}</UiButton>
    </template>

    <div class="pv__bar">
      <div class="pv__find">
        <UiInput
          v-model="query"
          type="search"
          class="pv__search"
          :placeholder="label('搜尋專案', 'Search projects')"
          :aria-label="label('搜尋專案', 'Search projects')"
        />
        <ul class="pv__legend" :aria-label="label('狀態圖例', 'Status legend')">
          <li class="pv__legend-item"><UiStatusMark state="open" :label="label('使用中', 'In use')" />{{ label('使用中', 'In use') }}</li>
          <li class="pv__legend-item"><UiStatusMark state="closed" :label="label('未開啟', 'Not open')" />{{ label('未開啟', 'Not open') }}</li>
          <li class="pv__legend-item"><UiStatusMark state="missing" :label="label('找不到', 'Missing')" />{{ label('找不到', 'Missing') }}</li>
        </ul>
      </div>
      <div class="pv__view" role="toolbar" :aria-label="label('檢視', 'View options')">
        <UiSelect
          :model-value="grouped ? 'group' : 'none'"
          :aria-label="label('分組', 'Group')"
          @update:model-value="grouped = $event === 'group'"
        >
          <option value="group">{{ label('分組：群組', 'Group: by group') }}</option>
          <option value="none">{{ label('分組：無', 'Group: none') }}</option>
        </UiSelect>
        <UiSelect
          :model-value="sort"
          :aria-label="label('排序', 'Sort')"
          @update:model-value="sort = $event === 'name' ? 'name' : 'recent'"
        >
          <option value="recent">{{ label('排序：最近開啟', 'Sort: last opened') }}</option>
          <option value="name">{{ label('排序：名稱', 'Sort: name') }}</option>
        </UiSelect>
        <UiTabs
          :model-value="viewMode"
          :tabs="[
            { id: 'cards', label: label('卡片', 'Cards') },
            { id: 'list', label: label('清單', 'List') },
          ]"
          :label="label('檢視方式', 'View mode')"
          @update:model-value="viewMode = $event === 'list' ? 'list' : 'cards'"
        />
      </div>
    </div>

    <p v-if="!registry.loading && registry.projects.length === 0 && registry.groups.length === 0" class="pv__empty">
      {{ label('尚無專案。請按「新增專案」或「開啟資料夾」開始。', 'No projects yet. Use "New" or "Open folder" to start.') }}
    </p>

    <template v-else>
      <template v-if="grouped">
        <UiPanel v-for="s in groupSections" :key="s.group.id" class="pv__box" :aria-label="s.group.name">
          <GroupHeader
            :group="s.group"
            :count="s.projects.length"
            :open="isGroupCurrent(s.group)"
            @navigate="(target) => openGroup(s.group, target)"
            @locate="locateGroup"
            @forget="forgetGroup"
            @delete="deleteGroup"
          />
          <ul class="pv__list" :class="viewMode">
            <li v-for="p in s.projects" :key="p.id">
            <ProjectCard
              :project="p"
              :current="isCurrent(p)"
              :mode="viewMode === 'cards' ? 'card' : 'list'"
              @open="openProjectCard"
              @toggle-archive="toggleArchive"
              @forget="forget"
              @locate="locate"
            />
            </li>
          </ul>
        </UiPanel>

        <section class="pv__ungrouped" aria-labelledby="pv-ungrouped">
          <header class="pv__sub">
            <UiIcon name="folder-open" />
            <h2 id="pv-ungrouped" class="pv__h2">{{ label('未分組', 'Ungrouped') }}</h2>
            <span class="pv__count">{{ label(`${ungrouped.length} 專案`, `${ungrouped.length} projects`) }}</span>
          </header>
          <ul class="pv__list" :class="viewMode">
            <li v-for="p in ungrouped" :key="p.id">
            <ProjectCard
              :project="p"
              :current="isCurrent(p)"
              :mode="viewMode === 'cards' ? 'card' : 'list'"
              @open="openProjectCard"
              @toggle-archive="toggleArchive"
              @forget="forget"
              @locate="locate"
            />
            </li>
            <li v-if="viewMode === 'cards'" class="pv__add-item">
              <!-- A tile: it fills its grid cell, so its height is not compared with other buttons. -->
              <UiButton class="pv__add" data-ui-flow @click="dialogOpen = true">
                <UiIcon name="plus" />
                {{ label('新增專案', 'New project') }}
              </UiButton>
            </li>
          </ul>
        </section>
      </template>

      <UiPanel v-else class="pv__box" :aria-label="label('全部專案', 'All projects')">
        <ul class="pv__list" :class="viewMode">
          <li v-for="p in active" :key="p.id">
            <ProjectCard
              :project="p"
              :current="isCurrent(p)"
              :mode="viewMode === 'cards' ? 'card' : 'list'"
              @open="openProjectCard"
              @toggle-archive="toggleArchive"
              @forget="forget"
              @locate="locate"
            />
          </li>
        </ul>
      </UiPanel>

      <section class="pv__archive" :aria-label="label('封存', 'Archived')">
        <h2 class="pv__h2">
          <UiButton
            variant="ghost"
            :aria-expanded="archivedOpen"
            aria-controls="pv-archived"
            @click="archivedOpen = !archivedOpen"
          >
            <UiIcon :name="archivedOpen ? 'chevron-down' : 'chevron-right'" />
            {{ label('封存', 'Archived') }}
            <span class="pv__num">{{ archived.length }}</span>
          </UiButton>
        </h2>
        <ul v-if="archivedOpen" id="pv-archived" class="pv__list" :class="viewMode">
          <li v-for="p in archived" :key="p.id">
            <ProjectCard
              :project="p"
              :current="isCurrent(p)"
              :mode="viewMode === 'cards' ? 'card' : 'list'"
              @open="openProjectCard"
              @toggle-archive="toggleArchive"
              @forget="forget"
              @locate="locate"
            />
          </li>
        </ul>
      </section>
    </template>

    <NewProjectDialog
      :open="dialogOpen"
      :groups="registry.groups"
      @close="dialogOpen = false"
      @created="onCreated"
    />
  </UiPage>
</template>

<style scoped>
.pv__bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--cat-space-3); }
.pv__find { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cat-space-3) var(--cat-space-4); min-width: 0; }
.pv__view { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cat-space-2); }
.pv__search { width: 280px; max-width: 100%; }

.pv__legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cat-space-1) var(--cat-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--cat-sub);
  font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono);
}

.pv__legend-item { display: inline-flex; align-items: center; gap: var(--cat-space-1); white-space: nowrap; }

.pv__sub { display: flex; align-items: center; gap: var(--cat-space-2); margin-bottom: var(--cat-space-2); }
.pv__h2 { margin: 0; font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); }
.pv__count,
.pv__num { color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }

.pv__list { margin: 0; padding: 0; list-style: none; }
.pv__list.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: var(--cat-space-4); }
.pv__list.list { display: grid; gap: var(--cat-space-1); }
.pv__add { width: 100%; min-height: 128px; height: 100%; flex-direction: column; border-style: dashed; }
.pv__archive { display: grid; gap: var(--cat-space-2); }
.pv__empty { margin: 0; color: var(--cat-sub); }
</style>
