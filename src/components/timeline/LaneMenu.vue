<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useLabel } from '@/i18n/label'
import OriginBadge from '@/components/OriginBadge.vue'

/** `none` is the pseudo lane that holds scheduled events without a known lane. */
export interface LaneOption {
  key: string
  name: string
  origin: 'own' | 'group' | 'none'
}

const props = withDefaults(defineProps<{ lanes: LaneOption[]; hidden: string[]; invalidKey?: string | null }>(), {
  invalidKey: null,
})

const emit = defineEmits<{
  toggle: [key: string]
  rename: [key: string, name: string]
  remove: [key: string]
  move: [key: string, delta: -1 | 1]
}>()

const label = useLabel()
const open = ref(false)
const root = ref<HTMLElement | null>(null)

const ownKeys = computed(() => props.lanes.filter((lane) => lane.origin === 'own').map((lane) => lane.key))
const shown = computed(() => props.lanes.filter((lane) => !props.hidden.includes(lane.key)).length)

function onDocPointerDown(event: Event) {
  if (open.value && root.value && !root.value.contains(event.target as Node)) open.value = false
}

onMounted(() => document.addEventListener('pointerdown', onDocPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocPointerDown))

function onRename(key: string, event: Event) {
  emit('rename', key, (event.target as HTMLInputElement).value)
}
</script>

<template>
  <div ref="root" class="lm">
    <button
      type="button"
      class="nl-btn nl-btn--sm nl-btn--secondary lm__toggle"
      aria-haspopup="true"
      :aria-expanded="open"
      @click="open = !open"
      @keydown.esc="open = false"
    >
      {{ label('軌道', 'Lanes') }}
      <span class="lm__count">{{ shown }}/{{ lanes.length }}</span>
    </button>

    <div v-if="open" class="lm__panel" role="group" :aria-label="label('軌道', 'Lanes')">
      <ul class="lm__list">
        <li v-for="lane in lanes" :key="lane.key" class="lm__item">
          <div class="lm__show">
            <input
              type="checkbox"
              :checked="!hidden.includes(lane.key)"
              :aria-label="label(`顯示 ${lane.name}`, `Show ${lane.name}`)"
              @change="emit('toggle', lane.key)"
            />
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
          <template v-if="lane.origin === 'own'">
            <button
              type="button"
              class="nl-btn nl-btn--sm nl-btn--ghost"
              :disabled="lane.key === ownKeys[0]"
              :aria-label="label(`上移 ${lane.name}`, `Move ${lane.name} up`)"
              @click="emit('move', lane.key, -1)"
            >↑</button>
            <button
              type="button"
              class="nl-btn nl-btn--sm nl-btn--ghost"
              :disabled="lane.key === ownKeys.at(-1)"
              :aria-label="label(`下移 ${lane.name}`, `Move ${lane.name} down`)"
              @click="emit('move', lane.key, 1)"
            >↓</button>
            <button
              type="button"
              class="nl-btn nl-btn--sm nl-btn--ghost"
              :aria-label="label(`刪除 ${lane.name}`, `Delete ${lane.name}`)"
              @click="emit('remove', lane.key)"
            >✕</button>
          </template>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.lm { position: relative; }
.lm__name--invalid { border-color: var(--danger); }
.lm__count { margin-left: 4px; color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; }
.lm__panel { position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 300px; padding: var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface-2); box-shadow: var(--shadow-md); }
.lm__list { display: grid; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
.lm__item { display: flex; align-items: center; gap: var(--space-1); }
.lm__show { display: flex; flex: 1; align-items: center; gap: var(--space-2); min-width: 0; font-size: 13px; }
.lm__name { flex: 1; min-width: 0; height: 28px; }
.lm__text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nl-btn:focus-visible, .lm input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
</style>
