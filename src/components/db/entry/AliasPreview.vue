<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import ImagePlaceholder from '@/components/db/ImagePlaceholder.vue'
import { listRelationAliases, listRelationsForEntry } from '@/api/timeline'
import { getEntryNames } from '@/api/summary'
import { listEntryAliases, type EffectiveAlias } from '@/api/world'
import { useToastStore } from '@/stores/toast'

const props = withDefaults(
  defineProps<{ entryId: string; handle: string; entryName: string; version?: number }>(),
  { version: 0 },
)

interface Mention {
  key: string
  mention: string
  text: string
  source: string
}

interface RelationLine {
  key: string
  text: string
}

interface RelationSpec {
  key: string
  kind: string
  otherId: string
  mine: string
}

const toast = useToastStore()
const uid = useId()
const aliases = ref<EffectiveAlias[]>([])
const relationLines = ref<RelationLine[]>([])

const primary = computed(() => aliases.value.find((a) => a.isPrimary))
const mentions = computed<Mention[]>(() => {
  const handle = props.handle
  const rows: Mention[] = [
    { key: 'default', mention: `@${handle}`, text: primary.value?.text ?? props.entryName, source: '預設名稱 Default' },
  ]
  for (const a of aliases.value) {
    if (a.key) rows.push({ key: a.id, mention: `@${handle}.${a.key}`, text: a.text, source: '條目別名 Entry alias' })
  }
  return rows
})
const unkeyed = computed(() => aliases.value.filter((a) => !a.key && !a.isPrimary))

async function load(id: string) {
  try {
    const [list, relations] = await Promise.all([listEntryAliases(id), listRelationsForEntry(id)])
    const aliasSets = await Promise.all(relations.map(async (r) => ({ r, ra: await listRelationAliases(r.id) })))
    const specs: RelationSpec[] = []
    for (const { r, ra } of aliasSets) {
      if (r.sourceEntryId === id) {
        for (const a of ra) {
          if (a.side === 'source') specs.push({ key: a.id, kind: r.kind, otherId: r.targetEntryId, mine: a.text })
        }
      }
      if (r.targetEntryId === id && r.bidirectional) {
        for (const a of ra) {
          if (a.side === 'target') specs.push({ key: a.id, kind: r.kind, otherId: r.sourceEntryId, mine: a.text })
        }
      }
    }
    const otherIds = [...new Set(specs.map((s) => s.otherId))]
    const names = otherIds.length > 0 ? await getEntryNames(otherIds) : []
    if (props.entryId !== id) return
    const nameOf = new Map(names.map((n) => [n.id, n.name]))
    aliases.value = list
    relationLines.value = specs.map((s) => ({
      key: s.key,
      text: `${s.kind}：${nameOf.get(s.otherId) ?? s.otherId} 眼中的 ${s.mine}`,
    }))
  } catch (e) {
    toast.pushError(e)
  }
}

watch(
  () => [props.entryId, props.version] as const,
  ([id]) => load(id),
  { immediate: true },
)
</script>

<template>
  <section class="ap" :aria-labelledby="`${uid}-title`">
    <h2 :id="`${uid}-title`" class="ap__title">在稿件裡引用 Mentioning in the manuscript</h2>
    <p class="nl-help">用 @代號 引用這個條目，稿件會顯示預設名稱；加上別名鍵可以改用另一個名稱。（語法暫定）</p>

    <p v-if="aliases.length === 0" class="nl-help">尚無別名</p>
    <table v-else class="ap__table">
      <thead>
        <tr>
          <th scope="col">引用 Mention</th>
          <th scope="col">顯示名稱 Shown as</th>
          <th scope="col">來源 Source</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in mentions" :key="row.key">
          <td class="ap__mono">{{ row.mention }}</td>
          <td>{{ row.text }}</td>
          <td class="nl-help">{{ row.source }}</td>
        </tr>
      </tbody>
    </table>

    <section v-if="relationLines.length > 0" class="ap__sub" :aria-labelledby="`${uid}-relations`">
      <h3 :id="`${uid}-relations`" class="ap__title">關係下的稱呼 Names under relations</h3>
      <ul class="ap__list">
        <li v-for="line in relationLines" :key="line.key">{{ line.text }}</li>
      </ul>
    </section>

    <section v-if="unkeyed.length > 0" class="ap__sub" :aria-labelledby="`${uid}-unkeyed`">
      <h3 :id="`${uid}-unkeyed`" class="ap__title">尚未設定別名鍵的別名</h3>
      <p class="nl-help">設定別名鍵後才能在稿件中選用</p>
      <ul class="ap__list ap__list--muted">
        <li v-for="a in unkeyed" :key="a.id">{{ a.text }}</li>
      </ul>
    </section>

    <section class="ap__gallery" :aria-labelledby="`${uid}-gallery`">
      <h3 :id="`${uid}-gallery`" class="ap__title">圖片庫 Image library</h3>
      <ImagePlaceholder label="新增圖片 Add image" disabled />
      <p class="nl-help">圖片匯入尚未支援</p>
    </section>
  </section>
</template>

<style scoped>
.ap {
  display: grid;
  gap: var(--space-3);
  min-width: 0;
}
.ap :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.ap__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
.ap__table {
  width: 100%;
  border-collapse: collapse;
  color: var(--ink);
}
.ap__table th,
.ap__table td {
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--border);
  text-align: left;
}
.ap__table th {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
}
.ap__mono {
  font-family: var(--font-mono);
  font-size: 11px;
}
.ap__sub {
  display: grid;
  gap: var(--space-2);
}
.ap__list {
  display: grid;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--ink);
}
.ap__list--muted {
  color: var(--ink-muted);
}
.ap__gallery {
  display: grid;
  justify-items: start;
  gap: var(--space-2);
}
</style>
