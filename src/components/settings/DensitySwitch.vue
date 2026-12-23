<script setup lang="ts">
import { computed } from 'vue'
import SegControl from '@/components/db/slots-designer/SegControl.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useDensityStore, type Density } from '@/stores/density'

const density = useDensityStore()
const label = useLabel()
const options = computed(() => [
  { value: 'compact', label: label('緊密', 'Compact') },
  { value: 'comfortable', label: label('舒適', 'Comfortable') },
])
</script>

<template>
  <SettingsCard
    heading-id="settings-density"
    :title="label('顯示密度', 'Density')"
    :info="label('舒適：清單、按鈕與欄位之間的空間較大。緊密：同一個畫面放得下較多內容。文字大小不變。', 'Comfortable leaves more room between rows, buttons and fields. Compact fits more on the screen. Text keeps its size.')"
  >
    <SegControl :label="label('顯示密度', 'Density')" :items="options" :model-value="density.choice" @update:model-value="density.choice = $event as Density" />
  </SettingsCard>
</template>
