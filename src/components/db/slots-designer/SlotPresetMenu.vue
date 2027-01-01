<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue'
import { useContextMenu, useMenuPanel } from '@/composables/useContextMenu'
import { SLOT_KIND_LABELS } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useSlotPresetsStore, type SlotPreset } from '@/stores/slotPresets'

const emit = defineEmits<{ pick: [preset: SlotPreset] }>()

const label = useLabel()
const store = useSlotPresetsStore()
const uid = useId()
const menu = useContextMenu()
const panel = ref<HTMLElement>()
const { left, top, onKeydown } = useMenuPanel(panel, {
  anchor: () => menu.state.value?.anchor,
  trigger: () => menu.state.value?.trigger,
  onDismiss: menu.dismiss,
  gap: 4,
  align: 'end',
})
const empty = computed(() => store.presets.length === 0)
const menuId = `${uid}-menu`
const helpId = `${uid}-help`

onMounted(() => void store.load())

function pick(preset: SlotPreset) {
  menu.dismiss(true)
  emit('pick', preset)
}
</script>

<template>
  <div class="sdm">
    <button
      type="button"
      class="nl-btn nl-btn--secondary"
      aria-haspopup="menu"
      :aria-expanded="!!menu.state.value"
      :aria-controls="menuId"
      :aria-describedby="empty ? helpId : undefined"
      :disabled="empty"
      @click="menu.toggle(undefined, $event.currentTarget as HTMLElement)"
    >
      {{ label('從預設新增', 'Add from preset') }}
    </button>
    <p v-if="empty" :id="helpId" class="nl-help sdm__help">
      {{ label('尚無欄位預設。可到全域設定的欄位預設新增', 'No slot presets yet. Add them in Global settings') }}
    </p>
    <Teleport to="body">
      <ul
        v-if="menu.state.value"
        :id="menuId"
        ref="panel"
        class="sdm__menu"
        role="menu"
        :aria-label="label('欄位預設', 'Slot presets')"
        :style="{ left: `${left}px`, top: `${top}px` }"
        @keydown="onKeydown"
      >
        <li v-for="preset in store.presets" :key="preset.id" role="none">
          <button type="button" role="menuitem" tabindex="-1" class="sdm__item" @click="pick(preset)">
            <span class="sdm__name">{{ preset.name }}</span>
            <span class="nl-tag">{{ SLOT_KIND_LABELS[preset.kind] }}</span>
          </button>
        </li>
      </ul>
    </Teleport>
  </div>
</template>

<style scoped>
.sdm {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.sdm__help {
  margin: 0;
}

.sdm__menu {
  position: fixed;
  z-index: var(--layer-menu);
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

.sdm__item:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -2px;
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
