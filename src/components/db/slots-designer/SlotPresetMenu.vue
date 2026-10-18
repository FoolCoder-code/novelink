<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { SLOT_KIND_LABELS } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useSlotPresetsStore, type SlotPreset } from '@/stores/slotPresets'

const emit = defineEmits<{ pick: [preset: SlotPreset] }>()

const label = useLabel()
const store = useSlotPresetsStore()
const uid = useId()
const root = ref<HTMLElement>()
const open = ref(false)
const empty = computed(() => store.presets.length === 0)
const menuId = `${uid}-menu`
const helpId = `${uid}-help`

onMounted(() => {
  void store.load()
  document.addEventListener('pointerdown', onPointerDown)
})

onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown))

function onPointerDown(event: Event) {
  if (open.value && !root.value?.contains(event.target as Node)) open.value = false
}

async function toggle() {
  open.value = !open.value
  if (!open.value) return
  await nextTick()
  root.value?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
}

function pick(preset: SlotPreset) {
  open.value = false
  emit('pick', preset)
}

function onMenuKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    open.value = false
    root.value?.querySelector<HTMLButtonElement>('button[aria-haspopup]')?.focus()
    return
  }
  const items = Array.from(root.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
  const index = items.indexOf(event.target as HTMLButtonElement)
  const step: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 }
  if (!(event.key in step) || index < 0) return
  event.preventDefault()
  items[(index + step[event.key]! + items.length) % items.length]?.focus()
}
</script>

<template>
  <div ref="root" class="sdm">
    <button
      type="button"
      class="nl-btn nl-btn--secondary"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="menuId"
      :aria-describedby="empty ? helpId : undefined"
      :disabled="empty"
      @click="toggle"
    >
      {{ label('從預設新增', 'Add from preset') }}
    </button>
    <p v-if="empty" :id="helpId" class="nl-help sdm__help">
      {{ label('尚無欄位預設。可到全域設定的欄位預設新增', 'No slot presets yet. Add them in Global settings') }}
    </p>
    <ul v-if="open" :id="menuId" class="sdm__menu" role="menu" :aria-label="label('欄位預設', 'Slot presets')" @keydown="onMenuKey">
      <li v-for="preset in store.presets" :key="preset.id" role="none">
        <button type="button" role="menuitem" class="sdm__item" @click="pick(preset)">
          <span class="sdm__name">{{ preset.name }}</span>
          <span class="nl-tag">{{ SLOT_KIND_LABELS[preset.kind] }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.sdm {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.sdm__help {
  margin: 0;
}

.sdm__menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 220px;
  margin: 0;
  padding: 4px;
  list-style: none;
  background: var(--surface-2);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
}

.sdm__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
}

.sdm__item:hover,
.sdm__item:focus-visible {
  background: var(--surface-3);
}

.sdm__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .sdm__item {
    transition: none;
  }
}
</style>
