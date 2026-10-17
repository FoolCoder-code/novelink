<script setup lang="ts">
import { FolderOpen } from 'lucide-vue-next'
import type { GroupRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'

defineProps<{ group: GroupRecord; count: number }>()

const emit = defineEmits<{ navigate: [target: 'db' | 'timeline' | 'settings'] }>()
const label = useLabel()
</script>

<template>
  <header class="gh">
    <FolderOpen class="gh__icon" :size="16" aria-hidden="true" />
    <h2 class="gh__name">{{ group.name }}</h2>
    <span class="nl-tag gh__tag">GROUP</span>
    <span class="gh__count">{{ label(`${count} 專案`, `${count} projects`) }}</span>
    <nav class="gh__actions" :aria-label="label('群組動作', 'Group actions')">
      <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="emit('navigate', 'db')">{{ label('設定庫', 'DB') }}</button>
      <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="emit('navigate', 'timeline')">{{ label('時間軸', 'Timeline') }}</button>
      <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="emit('navigate', 'settings')">{{ label('設定', 'Settings') }}</button>
    </nav>
  </header>
</template>

<style scoped>
.gh {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  margin-bottom: 8px;
}

.gh__icon { color: var(--ink-muted); flex: none; }

.gh__name { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }

.gh__tag { border-color: var(--accent-text); color: var(--accent-text); }

.gh__count { color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; line-height: 16px; }

.gh__actions { display: flex; flex-wrap: wrap; gap: 4px; margin-left: auto; }

.gh__actions .nl-btn { color: var(--accent-text); }
</style>
