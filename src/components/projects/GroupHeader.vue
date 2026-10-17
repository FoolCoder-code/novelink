<script setup lang="ts">
import { computed } from 'vue'
import { FolderOpen, FolderX } from 'lucide-vue-next'
import type { GroupRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'

const props = withDefaults(defineProps<{ group: GroupRecord; count: number; open?: boolean }>(), { open: false })

const emit = defineEmits<{
  navigate: [target: 'db' | 'timeline' | 'settings']
  locate: [group: GroupRecord]
  forget: [group: GroupRecord]
}>()
const label = useLabel()

// Same state words as the project cards: missing wins, then in use (attached to the open session), else not open.
const status = computed(() => (props.group.missing ? 'missing' : props.open ? 'open' : 'closed'))
const statusText = computed(() => {
  if (status.value === 'missing') return label('找不到', 'Missing')
  return status.value === 'open' ? label('使用中', 'In use') : label('未開啟', 'Not open')
})
</script>

<template>
  <header class="gh">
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
    <span class="nl-tag gh__tag">GROUP</span>
    <span class="gh__count">{{ label(`${count} 專案`, `${count} projects`) }}</span>
    <nav class="gh__actions" :aria-label="label('群組動作', 'Group actions')">
      <template v-if="group.missing">
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('locate', group)">{{ label('重新定位', 'Locate') }}</button>
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('forget', group)">{{ label('從清單移除（不刪除檔案）', 'Remove from list (files kept)') }}</button>
      </template>
      <template v-else>
        <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="emit('navigate', 'db')">{{ label('設定庫', 'DB') }}</button>
        <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="emit('navigate', 'timeline')">{{ label('時間軸', 'Timeline') }}</button>
        <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="emit('navigate', 'settings')">{{ label('設定', 'Settings') }}</button>
      </template>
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

.gh__tag { border-color: var(--accent-text); color: var(--accent-text); }

.gh__count { flex: none; white-space: nowrap; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; }

.gh__actions { display: flex; flex-wrap: wrap; gap: var(--space-4); min-width: 0; margin-left: auto; }

.gh__actions .nl-btn { max-width: 100%; height: auto; min-height: var(--control-xs); white-space: normal; text-align: center; color: var(--accent-text); font-size: 13px; }
</style>
