<script setup lang="ts">
import { computed } from 'vue'
import { ICON_STROKE, ICONS, type IconName } from './icons'

const props = withDefaults(defineProps<{ name: IconName; size?: number; label?: string }>(), { size: 16 })

const icon = computed(() => ICONS[props.name])
</script>

<template>
  <component
    :is="icon"
    :size="size"
    :stroke-width="ICON_STROKE"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : 'true'"
    data-ui="icon"
    :data-ui-size="String(size)"
  />
</template>
