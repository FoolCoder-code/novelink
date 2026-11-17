<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import { type FontScaleKey, scaleOf, useFontSizeStore } from '@/stores/fontSize'
import UiChoice from '@/ui/UiChoice.vue'
import UiPanel from '@/ui/UiPanel.vue'

const fontSize = useFontSizeStore()
const label = useLabel()

const options = computed<{ value: FontScaleKey; name: string }[]>(() => [
  { value: 'small', name: label('小', 'Small') },
  { value: 'default', name: label('預設', 'Default') },
  { value: 'medium', name: label('中', 'Medium') },
  { value: 'large', name: label('大', 'Large') },
  { value: 'extraLarge', name: label('特大', 'Extra large') },
])

function percent(key: FontScaleKey): string {
  return `${Math.round(scaleOf(key) * 100)}%`
}
</script>

<template>
  <UiPanel heading-id="settings-font-size" :title="label('介面縮放', 'Interface scale')">
    <p id="settings-font-size-note" class="nl-font-size__note">{{ label('縮放整個介面', 'Scales the whole interface') }}</p>
    <UiChoice
      :model-value="fontSize.choice"
      :options="options.map((option) => ({ value: option.value, label: option.name, nameId: `font-size-${option.value}` }))"
      labelledby="settings-font-size"
      describedby="settings-font-size-note"
      @update:model-value="fontSize.choice = $event as FontScaleKey"
    >
      <template #option="{ option }">
        <span class="nl-font-size__head">
          <span :id="option.nameId" class="nl-font-size__name">{{ option.label }}</span>
          <span class="nl-font-size__percent">{{ percent(option.value as FontScaleKey) }}</span>
        </span>
        <span class="nl-font-size__sample" :style="{ fontSize: `${15 * scaleOf(option.value as FontScaleKey)}px` }">
          {{ label('林默把外套拉到下巴，沒有回頭。', 'Lin Mo pulled his coat up to his chin.') }}
        </span>
      </template>
    </UiChoice>
  </UiPanel>
</template>

<style scoped>
.nl-font-size__note { margin: 0 0 var(--cat-space-3); color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
.nl-font-size__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--cat-space-2); width: 100%; }
.nl-font-size__percent { font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); }
.nl-font-size__sample { overflow-wrap: anywhere; font-weight: 400; }
</style>
