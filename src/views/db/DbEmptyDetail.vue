<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Plus } from 'lucide-vue-next'
import NewTypeDialog from '@/components/db/NewTypeDialog.vue'
import { useLabel } from '@/i18n/label'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'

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
  <section class="dbe">
    <p class="dbe__text">{{ text }}</p>
    <template v-if="props.showNewType">
      <button type="button" class="nl-btn nl-btn--secondary" @click="dialogOpen = true">
        <Plus aria-hidden="true" />
        {{ label('新增類型', 'New type') }}
      </button>
      <NewTypeDialog :open="dialogOpen" @close="dialogOpen = false" @created="onCreated" />
    </template>
  </section>
</template>

<style scoped>
.dbe {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  height: 100%;
  padding: 16px;
  color: var(--ink-muted);
  font-size: 13px;
}
.dbe .nl-btn svg { margin-right: 4px; }
</style>
