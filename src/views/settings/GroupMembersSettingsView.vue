<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { GroupMember } from '@/api/groupSettings'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useLabel } from '@/i18n/label'
import { useGroupSettingsStore } from '@/stores/groupSettings'
import { useToastStore } from '@/stores/toast'
import { groupSettingsNav } from './groupSettingsNav'
import UiPanel from '@/ui/UiPanel.vue'
import UiRow from '@/ui/UiRow.vue'
import UiRows from '@/ui/UiRows.vue'
import UiSelect from '@/ui/UiSelect.vue'
import UiStack from '@/ui/UiStack.vue'

const label = useLabel()
const store = useGroupSettingsStore()
const toast = useToastStore()

const sort = ref('name')
const sortOptions = computed(() => [
  { value: 'name', label: label('名稱', 'Name') },
  { value: 'path', label: label('路徑', 'Path') },
])
const navTitle = computed(() => label('群組設定', 'Group'))
const title = computed(() => label('群組設定 · 成員專案', 'Group settings · Members'))
const items = computed(() => groupSettingsNav(label))
const members = computed(() => sortedMembers(store.saved.members, sort.value))

/** Unnamed members sort last when sorting by name. */
function sortedMembers(list: GroupMember[], key: string): GroupMember[] {
  return [...list].sort((a, b) => {
    if (key === 'path') return a.path.localeCompare(b.path)
    if (a.name === null || b.name === null) return Number(a.name === null) - Number(b.name === null)
    return a.name.localeCompare(b.name)
  })
}

function displayName(member: GroupMember): string {
  if (member.status === 'unreadable') return label('名稱無法讀取', 'Name unavailable')
  return member.name ?? label('未命名專案', 'Untitled project')
}

onMounted(async () => {
  try {
    await store.load()
  } catch (error) {
    toast.pushError(error)
  }
})
</script>

<template>
  <SettingsLayout :nav-title="navTitle" :title="title" :items="items">
    <UiPanel
      heading-id="group-members-title"
      :title="label('成員專案', 'Members')"
      :subtitle="label('加入群組的專案。加入與移出由專案端管理', 'Projects in this group. Projects join and leave from their own side')"
    >
      <UiStack>
        <div class="nl-members__bar">
          <UiSelect v-model="sort" :aria-label="label('排序', 'Sort')">
            <option v-for="option in sortOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </UiSelect>
        </div>

        <UiRows v-if="members.length > 0" :aria-label="label('成員專案', 'Members')">
          <UiRow v-for="member in members" :key="member.projectId" class="nl-members__row">
            <span class="nl-members__name">{{ displayName(member) }}</span>
            <span class="nl-members__path">{{ member.path }}</span>
            <span v-if="member.status === 'missing'" class="nl-members__missing">{{ label('找不到檔案', 'File missing') }}</span>
          </UiRow>
        </UiRows>
        <p v-else class="nl-members__empty">
          {{ label('尚無成員專案。專案加入此群組後會出現在這裡。', 'No member projects yet. A project appears here after it joins this group.') }}
        </p>
      </UiStack>
    </UiPanel>
  </SettingsLayout>
</template>

<style scoped>
.nl-members__bar { max-width: 240px; }
.nl-members__path { min-width: 0; overflow-wrap: anywhere; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }
.nl-members__missing { color: var(--cat-danger); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.nl-members__empty { margin: 0; color: var(--cat-sub); }
.nl-members__row :deep([data-ui='row-main']) { flex-wrap: wrap; gap: var(--cat-space-1) var(--cat-space-3); }
</style>
