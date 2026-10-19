<script setup lang="ts">
import { computed } from 'vue'
import EntityShape from '@/components/db/EntityShape.vue'
import { laneMark, type LaneAppearance } from '@/timeline/lane'

const props = defineProps<{ lane: LaneAppearance }>()

const mark = computed(() => laneMark(props.lane))
</script>

<template>
  <span v-if="mark.folder" class="lane-mark" aria-hidden="true" />
  <EntityShape v-else :shape="mark.shape" :color="mark.color" />
</template>

<style scoped>
.lane-mark { flex: none; box-sizing: border-box; width: 12px; height: 12px; border: 1.5px solid var(--ink-muted); border-radius: 2px; }
</style>
