<script setup lang="ts">
import type { ProjectRecord } from '@/api/registry'
import ProjectCard from './ProjectCard.vue'
import ProjectFolderStack from './ProjectFolderStack.vue'

/** A set of projects as a folder stack, or as card rows in list view. One place wires the four project events. */
defineProps<{ projects: ProjectRecord[]; view: 'cards' | 'list'; currentId: string | null }>()

const emit = defineEmits<{
  open: [project: ProjectRecord]
  toggleArchive: [project: ProjectRecord]
  forget: [project: ProjectRecord]
  locate: [project: ProjectRecord]
}>()
</script>

<template>
  <ProjectFolderStack
    v-if="view === 'cards'"
    :projects="projects"
    :current-id="currentId"
    @open="emit('open', $event)"
    @toggle-archive="emit('toggleArchive', $event)"
    @forget="emit('forget', $event)"
    @locate="emit('locate', $event)"
  />
  <ul v-else class="pc-list">
    <li v-for="p in projects" :key="p.id">
      <ProjectCard
        :project="p"
        :current="currentId === p.id"
        mode="list"
        @open="emit('open', $event)"
        @toggle-archive="emit('toggleArchive', $event)"
        @forget="emit('forget', $event)"
        @locate="emit('locate', $event)"
      />
    </li>
  </ul>
</template>

<style scoped>
.pc-list {
  container: pc-list / inline-size;
  display: grid;
  gap: 4px;
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}
</style>
