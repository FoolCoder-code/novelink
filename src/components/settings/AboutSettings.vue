<script setup lang="ts">
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'

const label = useLabel()
</script>

<template>
  <SettingsCard heading-id="settings-about" :title="label('關於', 'About')" subtitle="NOVELINK">
    <p class="nl-about__text">{{ label('版本資訊尚未接線', 'Version info is not wired yet') }}</p>
  </SettingsCard>
</template>

<style scoped>
.nl-about__text {
  margin: 0;
  color: var(--ink);
}
</style>
