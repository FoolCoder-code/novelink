<script setup lang="ts">
import { projectSettingsNav } from './projectSettingsNav'
import { computed, ref } from 'vue'
import CalendarSettings from '@/components/settings/calendar/CalendarSettings.vue'
import SettingsLayout from '@/components/settings/SettingsLayout.vue'
import { useLabel } from '@/i18n/label'
import { groupSettingsNav } from './groupSettingsNav'

/** Project and group settings share this page. The route passes which window owns the rulesets. */
const props = defineProps<{ own: 'project' | 'group' }>()

const label = useLabel()
const section = ref<InstanceType<typeof CalendarSettings> | null>(null)
const dirty = computed(() => section.value?.dirty ?? false)
const saving = computed(() => section.value?.saving ?? false)

const isProject = computed(() => props.own === 'project')
const navTitle = computed(() => (isProject.value ? label('專案設定', 'Project') : label('群組設定', 'Group')))
const title = computed(() =>
  isProject.value ? label('專案設定 · 曆法', 'Project settings · Calendar') : label('群組設定 · 曆法', 'Group settings · Calendar'),
)
const items = computed(() => (isProject.value ? projectSettingsNav(label) : groupSettingsNav(label)))
</script>

<template>
  <SettingsLayout :nav-title="navTitle" :title="title" :items="items" current="calendar" wide>
    <template #actions>
      <button type="button" class="nl-btn nl-btn--secondary" :disabled="!dirty || saving" @click="section?.revert()">
        {{ label('還原', 'Revert') }}
      </button>
      <button type="button" class="nl-btn nl-btn--primary" :disabled="!dirty || saving" @click="section?.save()">
        {{ saving ? label('儲存中…', 'Saving…') : label('儲存', 'Save') }}
      </button>
    </template>
    <CalendarSettings ref="section" :own="own" />
  </SettingsLayout>
</template>
