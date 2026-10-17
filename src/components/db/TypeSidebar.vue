<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowDown, Plus, SlidersHorizontal } from 'lucide-vue-next'
import EntityShape from '@/components/db/EntityShape.vue'
import NewTypeDialog from '@/components/db/NewTypeDialog.vue'
import VersionSwitch from '@/components/db/VersionSwitch.vue'
import type { EffectiveType } from '@/api/world'
import { useLabel } from '@/i18n/label'
import { useDbStore } from '@/stores/db'
import { useLastEntryStore } from '@/stores/lastEntry'
import { useSessionStore } from '@/stores/session'

const db = useDbStore()
const session = useSessionStore()
const lastEntries = useLastEntryStore()
const route = useRoute()
const router = useRouter()
const label = useLabel()

const dialogOpen = ref(false)
const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))
const activeTypeId = computed(() => (typeof route.params.typeId === 'string' ? route.params.typeId : null))

// Keeps the Slots sub-page when switching types; other sub-pages are per-entry.
const onSlots = computed(() => route.matched.at(-1)?.path.endsWith('/:typeId/slots') ?? false)

function typeBase(id: string): string {
  return `${prefix.value}/${id}`
}

function typeTo(id: string): string {
  return onSlots.value ? `${typeBase(id)}/slots` : typeBase(id)
}

// Remembers the entry page shown for the active type, so the Slots toggle can return to it.
watch(
  () => route.path,
  () => {
    if (activeTypeId.value && typeof route.params.entryId === 'string') {
      lastEntries.remember(typeBase(activeTypeId.value), route.path)
    }
  },
  { immediate: true },
)

// Off goes to the designer; on returns to the last entry, or the type's entry list.
async function toggleSlots() {
  const id = activeTypeId.value
  if (!id) return
  const base = typeBase(id)
  await router.push(onSlots.value ? (lastEntries.recall(base) ?? base) : `${base}/slots`)
}

const isProject = computed(() => session.kind !== 'group')

function inheritedLabel(n: number): string {
  return label(`繼承自群組 ${n} 個`, 'Inherited from the group')
}

function inherited(t: EffectiveType): number {
  return db.inheritedCounts[t.entryType.id] ?? 0
}

function isActive(t: EffectiveType): boolean {
  return activeTypeId.value === t.entryType.id
}

async function onCreated(typeId: string) {
  dialogOpen.value = false
  await db.refresh()
  await router.push(typeBase(typeId))
}
</script>

<template>
  <div class="dbs">
    <div class="dbs__head">
      <h2 class="dbs__title">{{ label('設定庫', 'DB') }}</h2>
      <VersionSwitch />
    </div>
    <nav class="dbs__nav" :aria-label="label('類型', 'Types')">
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
              <template v-if="isProject">
                <span class="dbs__tally">
                  <template v-if="inherited(t) > 0">
                    <span class="dbs__inherited" :title="inheritedLabel(inherited(t))">
                      <ArrowDown role="img" :aria-label="label('從群組繼承', 'Inherited from group')" :size="11" />
                      {{ inherited(t) }}
                    </span>
                    <span class="dbs__sep" aria-hidden="true">|</span>
                  </template>
                  <span class="dbs__count">{{ db.counts[t.entryType.id] ?? 0 }}</span>
                </span>
              </template>
              <template v-else>
                <span v-if="t.source === 'group'" class="dbs__group" :title="label('群組類型', 'Group type')">{{ label('群組', 'Group') }}</span>
                <span class="dbs__count">{{ db.counts[t.entryType.id] ?? 0 }}</span>
                <span
                  v-if="inherited(t) > 0"
                  class="dbs__inherited"
                  role="img"
                  :aria-label="inheritedLabel(inherited(t))"
                  :title="inheritedLabel(inherited(t))"
                >
                  <ArrowDown aria-hidden="true" :size="11" />
                  {{ inherited(t) }}
                </span>
              </template>
            </a>
          </RouterLink>
        </li>
      </ul>
    </nav>
    <div class="dbs__foot">
      <button type="button" class="nl-btn nl-btn--secondary" @click="dialogOpen = true">
        <Plus aria-hidden="true" />
        {{ label('新增類型', 'New type') }}
      </button>
      <button
        type="button"
        class="nl-btn nl-btn--secondary"
        :aria-pressed="onSlots"
        :disabled="!activeTypeId"
        @click="toggleSlots"
      >
        <SlidersHorizontal aria-hidden="true" />
        {{ label('欄位設計', 'Slots') }}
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
.dbs__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 8px 12px;
}
.dbs__title {
  margin: 0;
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
/* Keep the 2px ring inside the list; the nav clips outside it. */
.dbs__row:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.dbs__row[aria-current='page'] { background: var(--accent-tint); color: var(--accent-text); }
.dbs__name { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dbs__group { flex: none; color: var(--ink-muted); font-size: 11px; }
.dbs__inherited {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dbs__tally {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  color: var(--ink-muted);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.dbs__sep { color: var(--ink-muted); }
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
.dbs__foot .nl-btn[aria-pressed='true'] { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.dbs__foot .nl-btn[aria-pressed='true']:hover { background: var(--accent-hover); }
@media (prefers-reduced-motion: reduce) {
  .dbs__row { transition: none; }
}
</style>
