<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { FolderOpen } from 'lucide-vue-next'
import VersionSwitch from '@/components/db/VersionSwitch.vue'
import { useLabel } from '@/i18n/label'

const label = useLabel()
</script>

<template>
  <div class="sf">
    <VersionSwitch />
    <RouterLink to="/projects" class="nl-btn nl-btn--secondary sf__projects">
      <FolderOpen aria-hidden="true" />
      {{ label('專案', 'Projects') }}
    </RouterLink>
  </div>
</template>

<style scoped>
.sf {
  display: grid;
  gap: 8px;
}
.sf__projects {
  justify-content: center;
  width: 100%;
  text-decoration: none;
}
.sf__projects svg { margin-right: 4px; }
</style>
