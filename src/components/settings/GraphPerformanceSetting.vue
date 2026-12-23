<script setup lang="ts">
import InfoTip from '@/components/InfoTip.vue'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'
import { useAppearanceStore } from '@/stores/appearance'

const label = useLabel()
const s = useAppearanceStore().state
</script>

<template>
  <SettingsCard heading-id="settings-graph" :title="label('效能', 'Performance')">
    <div class="nl-switch">
      <label for="graph-performance">{{ label('效能優先', 'Performance first') }}</label>
      <InfoTip
        id="graph-performance-note"
        :text="label('開啟：放開節點後約 2 秒停下，較省電，但可能還沒排開，箭頭也不流動。關閉：約 4 秒停下，排得更開。只影響這台電腦。', 'On: the graph rests about 2 seconds after you let go of a node. It saves power, but nodes may not be fully spread out and the arrows stand still. Off: about 4 seconds, spread out better. Affects this computer only.')"
      />
      <button
        id="graph-performance"
        type="button"
        role="switch"
        class="nl-switch__track"
        aria-describedby="graph-performance-note"
        :aria-checked="s.graphPerformance"
        @click="s.graphPerformance = !s.graphPerformance"
      />
    </div>
  </SettingsCard>
</template>
