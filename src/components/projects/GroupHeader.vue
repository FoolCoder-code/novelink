<script setup lang="ts">
import { computed, ref } from 'vue'
import type { GroupRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'
import UiButton from '@/ui/UiButton.vue'
import UiMenu from '@/ui/UiMenu.vue'
import UiMenuItem from '@/ui/UiMenuItem.vue'
import UiStatusMark from '@/ui/UiStatusMark.vue'
import UiTag from '@/ui/UiTag.vue'

const props = withDefaults(defineProps<{ group: GroupRecord; count: number; open?: boolean }>(), { open: false })

const emit = defineEmits<{
  navigate: [target: 'db' | 'timeline' | 'settings']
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

const menuOpen = ref(false)
function removeText(): string {
  return label('從清單移除（資料夾與專案保留）', 'Remove from list (folder and projects kept)')
}

function fromMenu(action: () => void) {
  menuOpen.value = false
  action()
}
</script>

<template>
  <header class="gh">
    <UiStatusMark :state="status" :label="statusText" />
    <h2 class="gh__name">{{ group.name }}</h2>
    <UiTag class="gh__tag">GROUP</UiTag>
    <span class="gh__count">{{ label(`${count} 專案`, `${count} projects`) }}</span>
    <nav class="gh__actions" :aria-label="label('群組動作', 'Group actions')">
      <template v-if="group.missing">
        <UiButton @click="emit('locate', group)">{{ label('重新定位', 'Locate') }}</UiButton>
        <UiButton @click="emit('forget', group)">{{ removeText() }}</UiButton>
      </template>
      <template v-else>
        <UiButton variant="ghost" @click="emit('navigate', 'db')">{{ label('設定庫', 'DB') }}</UiButton>
        <UiButton variant="ghost" @click="emit('navigate', 'timeline')">{{ label('時間軸', 'Timeline') }}</UiButton>
        <UiButton variant="ghost" @click="emit('navigate', 'settings')">{{ label('設定', 'Settings') }}</UiButton>
      </template>
      <UiMenu v-model:open="menuOpen" :label="label('更多動作', 'More actions')">
        <UiMenuItem @click="fromMenu(() => emit('forget', group))">{{ removeText() }}</UiMenuItem>
        <UiMenuItem v-if="!group.missing" :disabled="open" @click="fromMenu(() => emit('delete', group))">
          {{ label('刪除群組', 'Delete group') }}
        </UiMenuItem>
      </UiMenu>
    </nav>
  </header>
</template>

<style scoped>
.gh {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--cat-space-2);
  min-height: var(--cat-control-h);
  margin-bottom: var(--cat-space-2);
}

.gh__name { flex: 0 1 auto; min-width: 0; margin: 0; overflow: hidden; font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); text-overflow: ellipsis; white-space: nowrap; }
.gh__count { color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); white-space: nowrap; }
.gh__actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cat-space-1); min-width: 0; margin-inline-start: auto; }
</style>
