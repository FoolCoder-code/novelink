<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Plus, SlidersHorizontal } from 'lucide-vue-next'
import EntityShape from '@/components/db/EntityShape.vue'
import NewTypeDialog from '@/components/db/NewTypeDialog.vue'
import type { EffectiveType } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'

const db = useDbStore()
const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const dialogOpen = ref(false)
const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))
const activeTypeId = computed(() => (typeof route.params.typeId === 'string' ? route.params.typeId : null))

function typeTo(id: string): string {
  return `${prefix.value}/${id}`
}

function isActive(t: EffectiveType): boolean {
  return activeTypeId.value === t.entryType.id
}

async function onCreated(typeId: string) {
  dialogOpen.value = false
  await db.refresh()
  await router.push(typeTo(typeId))
}
</script>

<template>
  <div class="dbs">
    <h2 class="dbs__title">設定庫 DB</h2>
    <nav class="dbs__nav" aria-label="類型 Types">
      <ul class="dbs__list">
        <li v-for="t in db.types" :key="t.entryType.id">
          <RouterLink v-slot="{ href, navigate }" :to="typeTo(t.entryType.id)" custom>
            <a
              :href="href"
              class="dbs__row"
              :aria-current="isActive(t) ? 'page' : undefined"
              @click="navigate"
            >
              <EntityShape :shape="t.entryType.shape" :color="t.entryType.color" />
              <span class="dbs__name">{{ t.entryType.name }}</span>
              <span
                v-if="t.source === 'group'"
                class="dbs__group"
                role="img"
                title="群組類型 Group type"
                aria-label="群組類型 Group type"
              >↓</span>
              <span class="dbs__count">{{ db.counts[t.entryType.id] ?? 0 }}</span>
            </a>
          </RouterLink>
        </li>
      </ul>
    </nav>
    <div class="dbs__foot">
      <button type="button" class="nl-btn nl-btn--secondary" @click="dialogOpen = true">
        <Plus aria-hidden="true" />
        新增類型 New type
      </button>
      <RouterLink
        v-if="activeTypeId"
        :to="`${prefix}/${activeTypeId}/slots`"
        class="nl-btn nl-btn--secondary"
      >
        <SlidersHorizontal aria-hidden="true" />
        欄位設計 Slots
      </RouterLink>
      <button v-else type="button" class="nl-btn nl-btn--secondary" disabled>
        <SlidersHorizontal aria-hidden="true" />
        欄位設計 Slots
      </button>
    </div>
    <NewTypeDialog :open="dialogOpen" @close="dialogOpen = false" @created="onCreated" />
  </div>
</template>

<style scoped>
.dbs {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 16px 8px 12px;
}
.dbs__title {
  margin: 0 8px 12px;
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
}
.dbs__nav {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}
.dbs__list {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.dbs__row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: var(--control-md);
  padding: 0 8px;
  border-radius: var(--radius-md);
  color: var(--ink);
  font-size: 13px;
  text-decoration: none;
  cursor: pointer;
  transition: background var(--dur-snap) var(--ease-out);
}
.dbs__row:hover { background: var(--surface-1); }
.dbs__row[aria-current='page'] { background: var(--accent-tint); color: var(--accent-text); }
.dbs__name { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dbs__group { color: var(--ink-muted); font-family: var(--font-mono); font-size: 11px; }
.dbs__count {
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dbs__foot {
  display: grid;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.dbs__foot .nl-btn {
  justify-content: center;
  width: 100%;
  text-decoration: none;
}
.dbs__foot .nl-btn svg { margin-right: 4px; }
@media (prefers-reduced-motion: reduce) {
  .dbs__row { transition: none; }
}
</style>
