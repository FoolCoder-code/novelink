<script setup lang="ts">
import { computed, ref } from 'vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { type KeybindAction, describeCaptureKey, formatKeybind, PAGE_SWITCH_ACTIONS, TIMELINE_CREATE_KEEP_SCALE, TIMELINE_KEEP_FINE, useKeybindsStore } from '@/stores/keybinds'

const keybinds = useKeybindsStore()
const label = useLabel()
const capturing = ref<KeybindAction | null>(null)
const announcement = ref('')

const cards = computed<{ heading: string; title: string; rows: { action: KeybindAction; name: string }[] }[]>(() => [
  {
    heading: 'settings-keybinds-link-picker',
    title: label('連結選單', 'Link picker'),
    rows: [
      { action: 'linkPickerDown', name: label('向下移動', 'Move down') },
      { action: 'linkPickerUp', name: label('向上移動', 'Move up') },
      { action: 'linkPickerConfirm', name: label('確認', 'Confirm') },
    ],
  },
  {
    heading: 'settings-keybinds-timeline',
    title: label('時間軸', 'Timeline'),
    rows: [
      { action: TIMELINE_KEEP_FINE, name: label('時間軸拖曳:保留較細單位', 'Timeline drag: keep finer units') },
      { action: TIMELINE_CREATE_KEEP_SCALE, name: label('時間軸建立:保留目前單位', 'Timeline create: keep current scale') },
    ],
  },
  {
    heading: 'settings-keybinds-pages',
    title: label('頁面切換', 'Page switch'),
    rows: PAGE_SWITCH_ACTIONS.map((action, i) => ({ action, name: label(`切換到第 ${i + 1} 頁`, `Switch to page ${i + 1}`) })),
  },
  {
    heading: 'settings-keybinds-mention',
    title: label('提及', 'Mention'),
    rows: [{ action: 'mentionInsert', name: label('插入提及', 'Insert mention') }],
  },
  {
    heading: 'settings-keybinds-undo',
    title: label('復原與重做', 'Undo and redo'),
    rows: [
      { action: 'undo', name: label('復原', 'Undo') },
      { action: 'redo', name: label('重做', 'Redo') },
    ],
  },
])

function startCapture(action: KeybindAction) {
  capturing.value = action
  announcement.value = label('請按下新的按鍵，Esc 取消。', 'Press a new key. Esc cancels.')
}

function cancelCapture() {
  if (capturing.value === null) return
  capturing.value = null
  announcement.value = label('已取消。', 'Cancelled.')
}

async function onCaptureKeydown(event: KeyboardEvent, action: KeybindAction) {
  if (capturing.value !== action || event.isComposing) return
  event.preventDefault()
  if (event.key === 'Escape') return cancelCapture()
  const descriptor = describeCaptureKey(event, action)
  if (!descriptor) return
  capturing.value = null
  if (await keybinds.setPrimary(action, descriptor)) {
    announcement.value = label(`已設為 ${formatKeybind(descriptor)}。`, `Set to ${formatKeybind(descriptor)}.`)
  }
}

async function reset(action: KeybindAction) {
  if (capturing.value === action) capturing.value = null
  if (await keybinds.resetKeybind(action)) {
    announcement.value = label('已還原。', 'Reset.')
  }
}

async function resetAll() {
  capturing.value = null
  if (await keybinds.resetAll()) {
    announcement.value = label('已全部還原。', 'All reset.')
  }
}
</script>

<template>
  <div class="nl-keybind">
    <p class="nl-keybind__sr" aria-live="polite">{{ announcement }}</p>
    <SettingsCard v-for="card in cards" :key="card.heading" :heading-id="card.heading" :title="card.title">
      <ul class="nl-keybind__list">
        <li v-for="row in card.rows" :key="row.action" class="nl-keybind__row">
          <span :id="`keybind-${row.action}-name`" class="nl-keybind__name">{{ row.name }}</span>
          <button
            type="button"
            class="nl-keybind__key"
            :class="{ 'is-capturing': capturing === row.action, 'is-invalid': keybinds.invalid === row.action }"
            :aria-invalid="keybinds.invalid === row.action ? 'true' : undefined"
            :aria-labelledby="`keybind-${row.action}-name keybind-${row.action}-value`"
            @click="startCapture(row.action)"
            @keydown="onCaptureKeydown($event, row.action)"
            @blur="cancelCapture"
          >
            <span :id="`keybind-${row.action}-value`" class="nl-keybind__value">
              {{ capturing === row.action ? label('按下按鍵…', 'Press a key…') : formatKeybind(keybinds.bindings[row.action].primary) }}
            </span>
          </button>
          <button type="button" class="nl-keybind__reset" :aria-label="`${row.name} ${label('還原', 'Reset')}`" @click="reset(row.action)">
            {{ label('還原', 'Reset') }}
          </button>
        </li>
      </ul>
    </SettingsCard>
    <div class="nl-keybind__foot">
      <button type="button" class="nl-keybind__reset" @click="resetAll">{{ label('全部還原', 'Reset all') }}</button>
    </div>
  </div>
</template>

<style scoped>
.nl-keybind__sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.nl-keybind {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.nl-keybind__list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-2) 0 0;
  list-style: none;
}

.nl-keybind__row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.nl-keybind__name {
  flex: 1;
  font-size: 13px;
  line-height: 22px;
  color: var(--ink);
}

.nl-keybind__key {
  min-width: 140px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
}

.nl-keybind__key.is-capturing {
  border-color: var(--accent-text);
  color: var(--accent-text);
}

.nl-keybind__key.is-invalid {
  border-color: var(--danger);
}

.nl-keybind__reset {
  height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-md);
  background: none;
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
}

.nl-keybind__reset:hover,
.nl-keybind__key:hover {
  background: var(--surface-2);
}

.nl-keybind__foot {
  display: flex;
  justify-content: flex-end;
}

.nl-keybind__key:focus-visible,
.nl-keybind__reset:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .nl-keybind__key,
  .nl-keybind__reset {
    transition: none;
  }
}
</style>
