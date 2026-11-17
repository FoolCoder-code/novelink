<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { SLOT_KIND_LABELS } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useSlotPresetsStore, type SlotPreset } from '@/stores/slotPresets'
import UiButton from '@/ui/UiButton.vue'
import UiTag from '@/ui/UiTag.vue'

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
  <div ref="root" class="cat-root sdm">
    <UiButton
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="menuId"
      :aria-describedby="empty ? helpId : undefined"
      :disabled="empty"
      @click="toggle"
    >
      {{ label('從預設新增', 'Add from preset') }}
    </UiButton>
    <p v-if="empty" :id="helpId" class="sdm__help">
      {{ label('尚無欄位預設。可到全域設定的欄位預設新增', 'No slot presets yet. Add them in Global settings') }}
    </p>
    <!-- Opened over the page, on purpose. -->
    <ul v-if="open" :id="menuId" class="sdm__menu" role="menu" data-layered :aria-label="label('欄位預設', 'Slot presets')" @keydown="onMenuKey">
      <li v-for="preset in store.presets" :key="preset.id" role="none">
        <button type="button" role="menuitem" class="sdm__item" @click="pick(preset)">
          <span class="sdm__name">{{ preset.name }}</span>
          <UiTag>{{ SLOT_KIND_LABELS[preset.kind] }}</UiTag>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.sdm { position: relative; display: inline-flex; align-items: center; gap: var(--cat-space-2); background: transparent; }
.sdm__help { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.sdm__menu { position: absolute; top: calc(100% + var(--cat-space-1)); right: 0; z-index: 10; display: flex; flex-direction: column; min-width: 220px; margin: 0; padding: 0; list-style: none; border: 1px solid var(--cat-ink); background: var(--cat-panel); }
.sdm__item { display: flex; align-items: center; justify-content: space-between; gap: var(--cat-space-2); width: 100%; height: var(--cat-control-h); padding: 0 var(--cat-space-3); border: 0; background: none; color: var(--cat-ink); font: 400 var(--cat-text-md) / 1 var(--cat-font-sans); cursor: pointer; }
.sdm__menu li + li .sdm__item { border-top: 1px solid var(--cat-line-soft); }
.sdm__item:hover,
.sdm__item:focus-visible { background: var(--cat-line-soft); }
.sdm__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
