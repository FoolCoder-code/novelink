<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getVersion } from '@tauri-apps/api/app'
import SettingsCard from '@/components/settings/SettingsCard.vue'
import { useLabel } from '@/i18n/label'

const label = useLabel()
const version = ref('')

onMounted(async () => {
  try {
    version.value = await getVersion()
  } catch {
    /* A plain browser has no app to ask. */
  }
})
</script>

<template>
  <SettingsCard heading-id="settings-about" title="Novelink">
    <p class="nl-about__text">{{ label('版本', 'Version') }} <span class="nl-about__version">{{ version || '—' }}</span></p>
  </SettingsCard>
</template>

<style scoped>
.nl-about__text {
  margin: 0;
  color: var(--ink);
}

.nl-about__version {
  font-family: var(--font-mono);
  font-size: 11px;
}
</style>
