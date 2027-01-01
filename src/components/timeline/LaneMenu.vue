<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useContextMenu, useMenuPanel } from '@/composables/useContextMenu'
import { useLabel } from '@/i18n/label'
import LaneMark from '@/components/timeline/LaneMark.vue'
import OriginBadge from '@/components/OriginBadge.vue'
import type { LaneAppearance } from '@/timeline/lane'

/** `none` is the pseudo lane that holds scheduled events without a known lane. */
export interface LaneOption extends LaneAppearance {
  key: string
  name: string
}

const props = withDefaults(defineProps<{ lanes: LaneOption[]; hidden: string[]; invalidKey?: string | null }>(), {
  invalidKey: null,
})

const emit = defineEmits<{
  toggle: [key: string]
  rename: [key: string, name: string]
  remove: [key: string]
  move: [key: string, delta: -1 | 1]
  edit: [key: string]
}>()

const label = useLabel()
const root = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement>()
const menu = useContextMenu()
// The panel stays open while a lane is edited in the inspector, which moves the toolbar: it follows the toggle.
const { left, top, onKeydown } = useMenuPanel(panel, {
  anchor: () => menu.state.value?.anchor,
  trigger: () => menu.state.value?.trigger,
  onDismiss: menu.dismiss,
  gap: 4,
  align: 'end',
  form: true,
  follow: () => root.value?.parentElement,
})

const ownKeys = computed(() => props.lanes.filter((lane) => lane.origin === 'own').map((lane) => lane.key))
const shown = computed(() => props.lanes.filter((lane) => !props.hidden.includes(lane.key)).length)

function onRename(key: string, event: Event) {
  emit('rename', key, (event.target as HTMLInputElement).value)
}

type LaneAction = 'up' | 'down' | 'delete'

const ACTIONS: LaneAction[] = ['up', 'down', 'delete']
const GLYPH: Record<LaneAction, string> = { up: '↑', down: '↓', delete: '✕' }

const uid = useId()
// The control whose reason is showing, under the pointer or keyboard focus.
const tip = ref<string | null>(null)

function controlId(index: number, action: LaneAction): string {
  return `${uid}-${index}-${action}`
}

function nameOf(lane: LaneOption, action: LaneAction): string {
  if (action === 'up') return label(`上移 ${lane.name}`, `Move ${lane.name} up`)
  if (action === 'down') return label(`下移 ${lane.name}`, `Move ${lane.name} down`)
  return label(`刪除 ${lane.name}`, `Delete ${lane.name}`)
}

function showTip(lane: LaneOption, index: number, action: LaneAction) {
  tip.value = reasonOf(lane, action) ? controlId(index, action) : null
}

// Lanes the user cannot change stay visible and say why, so only own lanes act.
function reasonOf(lane: LaneOption, action: LaneAction): string | undefined {
  if (lane.origin !== 'own') {
    return lane.origin === 'none'
      ? label('沒有軌道的事件不能移動或刪除', 'Events without a lane cannot be moved or deleted')
      : label('群組軌道不能在專案中移動或刪除，請到群組視窗', 'Group lanes cannot be moved or deleted from a project')
  }
  if (action === 'up' && lane.key === ownKeys.value[0]) return label('已在最上方', 'Already first')
  if (action === 'down' && lane.key === ownKeys.value.at(-1)) return label('已在最下方', 'Already last')
  return undefined
}

function act(lane: LaneOption, action: LaneAction) {
  if (reasonOf(lane, action)) return
  if (action === 'delete') emit('remove', lane.key)
  else emit('move', lane.key, action === 'up' ? -1 : 1)
}
</script>

<template>
  <div ref="root" class="lm">
    <button
      type="button"
      class="nl-btn nl-btn--sm nl-btn--secondary lm__toggle"
      aria-haspopup="true"
      :aria-expanded="!!menu.state.value"
      @click="menu.toggle(undefined, $event.currentTarget as HTMLElement)"
    >
      {{ label('軌道', 'Lanes') }}
      <span class="lm__count">{{ shown }}/{{ lanes.length }}</span>
    </button>

    <Teleport to="body">
      <div
        v-if="menu.state.value"
        ref="panel"
        class="lm__panel"
        role="group"
        :aria-label="label('軌道', 'Lanes')"
        :style="{ left: `${left}px`, top: `${top}px` }"
        @keydown="onKeydown"
      >
        <ul class="lm__list">
          <li v-for="(lane, index) in lanes" :key="lane.key" class="lm__item">
            <div class="lm__show">
              <input
                type="checkbox"
                :checked="!hidden.includes(lane.key)"
                :aria-label="label(`顯示 ${lane.name}`, `Show ${lane.name}`)"
                @change="emit('toggle', lane.key)"
              />
              <LaneMark :lane="lane" />
              <input
                v-if="lane.origin === 'own'"
                class="nl-input lm__name"
                :class="{ 'lm__name--invalid': lane.key === invalidKey }"
                type="text"
                :value="lane.name"
                :aria-invalid="lane.key === invalidKey ? 'true' : undefined"
                :aria-label="label('軌道名稱', 'Lane name')"
                @change="onRename(lane.key, $event)"
              />
              <span v-else class="lm__text">{{ lane.name }}</span>
            </div>
            <OriginBadge v-if="lane.origin === 'group'" origin="group" />
            <button
              v-if="lane.origin === 'own'"
              type="button"
              class="nl-btn nl-btn--sm nl-btn--ghost lm__act"
              :aria-label="label(`編輯 ${lane.name}`, `Edit ${lane.name}`)"
              @click="emit('edit', lane.key)"
            >{{ label('編輯', 'Edit') }}</button>
            <button
              v-for="action in ACTIONS"
              :key="action"
              type="button"
              class="nl-btn nl-btn--sm nl-btn--ghost lm__act"
              :aria-disabled="reasonOf(lane, action) ? 'true' : undefined"
              :aria-describedby="reasonOf(lane, action) ? controlId(index, action) : undefined"
              :aria-label="nameOf(lane, action)"
              @click="act(lane, action)"
              @pointerenter="showTip(lane, index, action)"
              @pointerleave="tip = null"
              @focus="showTip(lane, index, action)"
              @blur="tip = null"
            >
              {{ GLYPH[action] }}
              <span
                v-if="reasonOf(lane, action)"
                :id="controlId(index, action)"
                v-show="tip === controlId(index, action)"
                class="lm__tip"
                aria-hidden="true"
              >{{ reasonOf(lane, action) }}</span>
            </button>
          </li>
        </ul>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.lm__name--invalid { border-color: var(--danger); }
.lm__count { margin-left: 4px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; }
.lm__panel { position: fixed; z-index: var(--layer-island); min-width: 300px; font-family: var(--font-sans); color: var(--ink); padding: var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface-2); box-shadow: var(--shadow-md); }
.lm__list { display: grid; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
.lm__item { display: flex; align-items: center; gap: var(--space-1); }
.lm__show { display: flex; flex: 1; align-items: center; gap: var(--space-2); min-width: 0; font-size: 13px; }
.lm__name { flex: 1; min-width: 0; height: 28px; }
.lm__text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lm__act { position: relative; }
.lm__act[aria-disabled='true'] { color: var(--ink-disabled); cursor: not-allowed; }
.lm__tip { position: absolute; right: 100%; top: 50%; z-index: 21; width: max-content; max-width: 240px; margin-right: 6px; padding: 4px 8px; transform: translateY(-50%); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-3); box-shadow: var(--shadow-md); color: var(--ink); font-size: 12px; line-height: 16px; white-space: normal; pointer-events: none; }
.nl-btn:focus-visible, .lm__panel input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
</style>
