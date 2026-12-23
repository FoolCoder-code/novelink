<script setup lang="ts">
import { compareNames } from '@/utils/names'
import { computed, onMounted, ref } from 'vue'
import type { GroupMember } from '@/api/groupSettings'
import ViewBar from '@/components/db/ViewBar.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useLabel } from '@/i18n/label'
import { useGroupSettingsStore } from '@/stores/groupSettings'
import { useToastStore } from '@/stores/toast'
import { groupSettingsNav } from './groupSettingsNav'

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
    return compareNames(a.name, b.name)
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
  <SettingsLayout :nav-title="navTitle" :title="title" :items="items" current="members">
    <SettingsCard
      heading-id="group-members-title"
      :title="label('成員專案', 'Members')"
      :info="label('加入群組的專案。加入與移出由專案端管理', 'Projects in this group. Projects join and leave from their own side')"
    >
      <ViewBar :sort-options="sortOptions" :sort="sort" @update:sort="sort = $event" />

      <ul v-if="members.length > 0" class="nl-members__list" :aria-label="label('成員專案', 'Members')">
        <li v-for="member in members" :key="member.projectId" class="nl-members__row">
          <span class="nl-members__name">{{ displayName(member) }}</span>
          <span class="nl-members__path">{{ member.path }}</span>
          <span v-if="member.status === 'missing'" class="nl-members__missing">{{ label('找不到檔案', 'File missing') }}</span>
        </li>
      </ul>
      <p v-else class="nl-members__empty">
        {{ label('尚無成員專案。專案加入此群組後會出現在這裡。', 'No member projects yet. A project appears here after it joins this group.') }}
      </p>
    </SettingsCard>
  </SettingsLayout>
</template>

<style scoped>
.nl-members__list {
  display: flex;
  flex-direction: column;
  margin: 0;
  padding: 0;
  list-style: none;
  max-width: 720px;
}

.nl-members__row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}

.nl-members__name {
  font-size: 14px;
  line-height: 22px;
  color: var(--ink);
}

.nl-members__path {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 13px;
  line-height: 22px;
  color: var(--ink-muted);
}

.nl-members__missing {
  font-size: 13px;
  line-height: 22px;
  color: var(--danger);
}

.nl-members__empty {
  margin: 0;
  font-size: 13px;
  line-height: 22px;
  color: var(--ink-muted);
}
</style>
