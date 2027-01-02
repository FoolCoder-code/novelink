<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { ArrowLeft } from 'lucide-vue-next'
import EntryList from '@/components/db/EntryList.vue'
import { useLabel } from '@/i18n/label'

const route = useRoute()
const label = useLabel()
const root = ref<HTMLElement | null>(null)
const entryId = computed(() => (route.params.entryId ? String(route.params.entryId) : ''))
const listTo = computed(() => `${route.path.startsWith('/group') ? '/group/db' : '/db'}/${String(route.params.typeId)}`)

// In one pane, the pane that had the focus is hidden, so the focus moves to the pane that replaced it.
function hidden(selector: string): boolean {
  const el = root.value?.querySelector<HTMLElement>(selector)
  return !!el && getComputedStyle(el).display === 'none'
}
watch(entryId, async (next, previous) => {
  await nextTick()
  if (next && hidden('.el')) root.value?.querySelector<HTMLElement>('.dbt__back')?.focus()
  else if (!next && previous && hidden('.dbt__detail')) root.value?.querySelector<HTMLElement>(`.el a[href$="/${previous}"]`)?.focus()
})
// A resize that hides the focused control moves the focus to what shows the same entry.
const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
  const active = document.activeElement as HTMLElement | null
  if (!entryId.value || !active || !root.value?.contains(active) || active.getClientRects().length > 0) return
  root.value.querySelector<HTMLElement>(hidden('.el') ? '.dbt__back' : `.el a[href$="/${entryId.value}"]`)?.focus()
})
watch(root, (el) => {
  observer?.disconnect()
  if (el) observer?.observe(el)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="root" class="dbt" :class="{ 'dbt--entry': entryId }">
    <EntryList />
    <div class="nl-glass nl-glass--panel dbt__detail">
      <RouterLink v-if="entryId" :to="listTo" class="nl-btn nl-btn--ghost nl-btn--sm dbt__back">
        <ArrowLeft aria-hidden="true" />
        {{ label('返回列表', 'Back to list') }}
      </RouterLink>
      <RouterView v-slot="{ Component, route: childRoute }">
        <component :is="Component" :key="String(childRoute.params.entryId ?? '')" />
      </RouterView>
    </div>
  </div>
</template>

<style scoped>
.dbt {
  container: dbt / inline-size;
  display: flex;
  gap: var(--space-3);
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  padding: var(--space-3);
}
.dbt__detail {
  flex: 1 1 0;
  min-width: 0;
  overflow: auto;
  border-radius: var(--radius-lg);
}
.dbt__back {
  display: none;
}
/* Narrower than the 320px list, the gap and a 400px entry, one pane shows at a time: the list, or the entry with a way back. */
@container dbt (max-width: 731px) {
  .dbt .el { flex: 1 1 0; width: auto; min-width: 0; }
  .dbt--entry .el { display: none; }
  .dbt:not(.dbt--entry) .dbt__detail { display: none; }
  .dbt__back { display: inline-flex; margin: var(--space-3) var(--space-6) 0; }
}
</style>
