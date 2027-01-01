<script setup lang="ts">
import { computed } from 'vue'
import { FolderOpen, FolderX } from 'lucide-vue-next'
import type { GroupRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'
import FolderMenu, { type FolderMenuSection } from './FolderMenu.vue'
import FolderToggle from './FolderToggle.vue'

const props = withDefaults(defineProps<{
    group: GroupRecord
    count: number
    open?: boolean
    tabbed?: boolean
    /** Set to show the collapse button: whether the box body is showing. */
    expanded?: boolean
    controls?: string
  }>(), {
  open: false,
  tabbed: false,
  expanded: undefined,
})

const emit = defineEmits<{
  navigate: [target: 'db' | 'timeline' | 'settings']
  create: [group: GroupRecord]
  toggle: []
  locate: [group: GroupRecord]
  forget: [group: GroupRecord]
  delete: [group: GroupRecord]
}>()
const label = useLabel()

// Same state words as the project cards: missing wins, then in use (attached to the open session), else not open.
const status = computed(() => (props.group.missing ? 'missing' : props.open ? 'open' : 'closed'))
const statusText = computed(() => {
  if (status.value === 'missing') return label('找不到', 'Missing')
  return status.value === 'open' ? label('使用中', 'In use') : label('未開啟', 'Not open')
})

function removeText(): string {
  return label('從清單移除（資料夾與專案保留）', 'Remove from list (folder and projects kept)')
}

// Group-level actions first, then what acts on the projects inside the group.
const sections = computed<FolderMenuSection[]>(() => {
  const group_ = props.group
  if (group_.missing) {
    return [
      {
        id: 'group',
        label: label('群組', 'Group'),
        items: [
          { key: 'locate', label: label('重新定位', 'Locate') },
          { key: 'forget', label: removeText() },
        ],
      },
    ]
  }
  return [
    {
      id: 'group',
      label: label('群組', 'Group'),
      items: [
        { key: 'db', label: label('設定庫', 'DB') },
        { key: 'timeline', label: label('時間軸', 'Timeline') },
        { key: 'settings', label: label('設定', 'Settings') },
        { key: 'forget', label: removeText() },
        {
          key: 'delete',
          label: label('刪除群組', 'Delete group'),
          danger: true,
          disabledReason: props.open ? label('群組開啟中，關閉後才能刪除', 'Close the group before deleting it') : undefined,
        },
      ],
    },
    { id: 'project', label: label('專案', 'Project'), items: [{ key: 'create', label: label('新增專案', 'New project') }] },
  ]
})

function onSelect(key: string) {
  if (key === 'db' || key === 'timeline' || key === 'settings') emit('navigate', key)
  else if (key === 'create') emit('create', props.group)
  else if (key === 'locate') emit('locate', props.group)
  else if (key === 'forget') emit('forget', props.group)
  else if (key === 'delete') emit('delete', props.group)
}
</script>

<template>
  <header class="gh" :class="{ 'gh--tabbed nl-folder-head': tabbed }">
    <div class="gh__tab" :class="{ 'nl-folder-tab': tabbed }">
    <FolderToggle v-if="expanded !== undefined" :open="expanded" :controls="controls" @toggle="emit('toggle')" />
    <span
      class="gh__icon"
      :class="`gh__icon--${status}`"
      role="img"
      :aria-label="statusText"
      :title="statusText"
    >
      <FolderX v-if="group.missing" :size="16" aria-hidden="true" />
      <FolderOpen v-else :size="16" aria-hidden="true" />
    </span>
    <h2 class="gh__name">{{ group.name }}</h2>
    <span class="gh__count">{{ label(`${count} 專案`, `${count} projects`) }}</span>
    </div>
    <nav class="gh__actions" :class="{ 'nl-folder-actions': tabbed }" :aria-label="label('群組動作', 'Group actions')">
      <FolderMenu :label="label('更多動作', 'More actions')" :sections="sections" @select="onSelect" />
    </nav>
  </header>
</template>

<style scoped>
.gh {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--control-md);
  margin-bottom: var(--space-2);
}

/* The name block is one unit, so the folder layout can lift it onto the folder's tab. */
.gh__tab { display: flex; flex: 0 1 auto; align-items: center; gap: var(--space-2); min-width: 0; }

.gh--tabbed { align-items: flex-start; margin-bottom: 0; }

.gh__icon { display: flex; flex: none; color: var(--ink-muted); }
.gh__icon--open { color: var(--success); }
.gh__icon--missing { color: var(--danger); }

.gh__name {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
}

.gh__count { flex: none; white-space: nowrap; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; }

.gh__actions { display: flex; flex-wrap: wrap; gap: var(--space-4); min-width: 0; margin-left: auto; }
</style>
