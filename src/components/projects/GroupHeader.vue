<script setup lang="ts">
import { computed, ref } from 'vue'
import { FolderOpen, FolderX } from 'lucide-vue-next'
import type { GroupRecord } from '@/api/registry'
import { useLabel } from '@/i18n/label'

const props = withDefaults(defineProps<{ group: GroupRecord; count: number; open?: boolean; tabbed?: boolean }>(), {
  open: false,
  tabbed: false,
})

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
  <header class="gh" :class="{ 'gh--tabbed': tabbed }">
    <div class="gh__tab">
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
    </div>
    <nav class="gh__actions" :aria-label="label('群組動作', 'Group actions')">
      <template v-if="group.missing">
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('locate', group)">{{ label('重新定位', 'Locate') }}</button>
        <button type="button" class="nl-btn nl-btn--secondary nl-btn--xs" @click="emit('forget', group)">{{ removeText() }}</button>
      </template>
      <template v-else>
        <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="emit('navigate', 'db')">{{ label('設定庫', 'DB') }}</button>
        <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="emit('navigate', 'timeline')">{{ label('時間軸', 'Timeline') }}</button>
        <button type="button" class="nl-btn nl-btn--ghost nl-btn--xs" @click="emit('navigate', 'settings')">{{ label('設定', 'Settings') }}</button>
      </template>
      <div class="gh__more">
        <button
          type="button"
          class="nl-btn nl-btn--ghost nl-btn--xs gh__more-btn"
          :aria-label="label('更多動作', 'More actions')"
          aria-haspopup="menu"
          :aria-expanded="menuOpen"
          @click="menuOpen = !menuOpen"
        >
          ⋯
        </button>
        <div v-if="menuOpen" class="gh__menu" role="menu" @keydown.esc="menuOpen = false">
          <button type="button" role="menuitem" @click="fromMenu(() => emit('forget', group))">{{ removeText() }}</button>
          <button
            v-if="!group.missing"
            type="button"
            role="menuitem"
            class="gh__menu-danger"
            :disabled="open"
            @click="fromMenu(() => emit('delete', group))"
          >
            {{ label('刪除群組', 'Delete group') }}
          </button>
        </div>
      </div>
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

/* On a group folder the name block sits on the folder's tab and the actions stay inside the body. */
.gh--tabbed { justify-content: flex-end; margin-bottom: 0; }
.gh--tabbed .gh__tab {
  position: absolute;
  top: -25px;
  left: -1px;
  height: 25px;
  max-width: 320px;
  padding: 0 14px;
  border: 1px solid var(--border-strong);
  border-bottom: 0;
  border-radius: 10px 10px 0 0;
  background: var(--surface-1);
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

.gh__more { position: relative; }
.gh__more-btn { width: 24px; padding: 0; font-size: 14px; }

.gh__menu {
  position: absolute;
  right: 0;
  top: 100%;
  z-index: 20;
  display: grid;
  min-width: 240px;
  padding: var(--space-1);
  background: var(--surface-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-popover);
}

.gh__menu button {
  height: 28px;
  padding: 0 var(--space-2);
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.gh__menu button:hover { background: var(--surface-0); }
.gh__menu .gh__menu-danger { color: var(--danger); }
.gh__menu button:disabled { color: var(--ink-muted); cursor: not-allowed; }
</style>
