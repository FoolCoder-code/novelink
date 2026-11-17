<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import NewTypeDialog from '@/components/db/NewTypeDialog.vue'
import { useLabel } from '@/i18n/label'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import UiButton from '@/ui/UiButton.vue'
import UiIcon from '@/ui/UiIcon.vue'

const props = withDefaults(defineProps<{ message?: string; showNewType?: boolean }>(), { showNewType: false })

const label = useLabel()
const text = computed(
  () => props.message ?? label('選擇左側條目，或按「新增條目」', 'Select an entry on the left, or press "New entry"'),
)

const db = useDbStore()
const session = useSessionStore()
const router = useRouter()
const dialogOpen = ref(false)
const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))

async function onCreated(typeId: string) {
  dialogOpen.value = false
  await db.refresh()
  await router.push(`${prefix.value}/${typeId}`)
}
</script>

<template>
  <section class="cat-root dbe">
    <p class="dbe__text">{{ text }}</p>
    <template v-if="props.showNewType">
      <UiButton @click="dialogOpen = true">
        <UiIcon name="plus" />
        {{ label('新增類型', 'New type') }}
      </UiButton>
      <NewTypeDialog :open="dialogOpen" @close="dialogOpen = false" @created="onCreated" />
    </template>
  </section>
</template>

<style scoped>
.dbe { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--cat-space-3); height: 100%; padding: var(--cat-space-4); color: var(--cat-sub); }
.dbe__text { margin: 0; }
</style>
