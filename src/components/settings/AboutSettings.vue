<script setup lang="ts">
import { useLabel } from '@/i18n/label'
import UiPanel from '@/ui/UiPanel.vue'

const label = useLabel()
</script>

<template>
  <UiPanel heading-id="settings-about" :title="label('關於', 'About')" subtitle="NOVELINK">
    <p class="nl-about__text">{{ label('版本資訊尚未接線', 'Version info is not wired yet') }}</p>
  </UiPanel>
</template>

<style scoped>
.nl-about__text { margin: 0; }
</style>
