<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import { useAppearanceStore } from '@/stores/appearance'

const label = useLabel()
const s = useAppearanceStore().state
</script>

<template>
  <div class="nl-gperf">
    <div class="nl-switch">
      <label for="graph-performance" class="nl-gperf__title">{{ label('效能優先', 'Performance first') }}</label>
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
    <p id="graph-performance-note" class="nl-gperf__note">
      {{
        label(
          '開啟：放開拖曳的節點後，關係圖約 2 秒就停下來，較省電，但節點可能還沒完全排開；懸停或選取節點時箭頭不流動。關閉（預設）：約 4 秒才停，排得更開，懸停或選取節點時箭頭會沿著關係流動，多用一些 CPU 與電力。第一次排版一律算完，之後開啟直接沿用。只影響這台機器。',
          'On: the graph comes to rest about 2 seconds after you let go of a node. It uses less power, but nodes may not be fully spread out, and the arrows of a hovered or selected node stand still. Off (default): it takes about 4 seconds, nodes spread out better, and arrows travel along the relations of a hovered or selected node. This costs a little more CPU and power. The first layout always runs to the end and is reused after that. Affects this machine only.',
        )
      }}
    </p>
  </div>
</template>

<style scoped>
.nl-gperf { display: flex; flex-direction: column; gap: 8px; }
.nl-gperf__title { font-size: 13px; font-weight: 600; color: var(--ink); }
.nl-gperf__note { margin: 0; max-width: 62ch; font-size: 12px; color: var(--ink-muted); }
</style>
