<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import type { EntrySource } from '@/api/world'
import EntityShape from '@/components/db/EntityShape.vue'
import EntityTag from '@/components/EntityTag.vue'
import { useLabel } from '@/i18n/label'
import OriginBadge from '@/components/OriginBadge.vue'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { formatMention } from '@/db/mention'

export type EntryTab = 'profile' | 'relations' | 'appearances'

const props = withDefaults(defineProps<{
  typeId: string
  entryId: string
  entryName: string
  typeName: string
  typeShape: string
  typeColor: string
  source: EntrySource
  tab: EntryTab
  canSave?: boolean
  saving?: boolean
  /** The entry's handle, shown as @handle. */
  handle?: string
  handleConflict?: boolean
  /** Only entries this file owns can be deleted. */
  deletable?: boolean
}>(), { deletable: false })

const emit = defineEmits<{ save: []; delete: [] }>()

const bilingual = useLabel()
const { tidy, simple } = useInterfaceLevel()
const COPIED_MS = 2000
const route = useRoute()
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | null = null

const prefix = computed(() => (route.path.startsWith('/group') ? '/group/db' : '/db'))
const base = computed(() => `${prefix.value}/${props.typeId}/${props.entryId}`)
const tabs = computed(() => [
  { key: 'profile' as const, label: bilingual('資料', 'Profile'), to: base.value },
  { key: 'relations' as const, label: simple.value ? bilingual('關係', 'Relations') : bilingual('關係與別名', 'Relations & aliases'), to: `${base.value}/relations` },
  { key: 'appearances' as const, label: bilingual('出現章節', 'Appearances'), to: `${base.value}/appearances` },
])
const mention = computed(() => formatMention({ handle: props.handle || props.entryName }))
const sourceMark = computed(() => {
  if (props.source === 'overridden') return `● ${bilingual('覆寫', 'Overridden')}`
  return ''
})

async function copyMention() {
  try {
    await navigator.clipboard.writeText(mention.value)
  } catch {
    return
  }
  copied.value = true
  if (copyTimer) clearTimeout(copyTimer)
  copyTimer = setTimeout(() => {
    copied.value = false
    copyTimer = null
  }, COPIED_MS)
}

onUnmounted(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <header class="eh">
    <div class="eh__top">
      <div class="eh__title">
        <p class="eh__crumb">{{ typeName }} / {{ entryName }}</p>
        <div class="eh__name">
          <EntityShape :shape="typeShape" :color="typeColor" :size="22" />
          <h1 class="eh__h1">{{ entryName }}</h1>
          <EntityTag :shape="typeShape" :color="typeColor" :text="typeName" />
        </div>
        <div class="eh__meta">
          <span v-if="!tidy" class="eh__mention">{{ mention }}</span>
          <span v-if="handleConflict" class="eh__conflict">{{ bilingual('代號衝突', 'Handle conflict') }}</span>
          <OriginBadge v-if="source === 'group'" origin="group" />
          <span v-else-if="sourceMark" class="eh__mark">{{ sourceMark }}</span>
          <span v-if="source !== 'own'" class="eh__hint">{{ bilingual('這是群組條目。覆寫的欄位只影響這個專案。', 'This is a group entry. Overrides affect only this project.') }}</span>
        </div>
      </div>
      <div class="eh__actions">
        <span class="eh__copied" role="status" aria-live="polite">{{ copied ? bilingual('已複製', 'Copied') : '' }}</span>
        <button type="button" class="nl-btn nl-btn--secondary" @click="copyMention">{{ bilingual('複製引用', 'Copy @') }}</button>
        <button v-if="deletable" type="button" class="nl-btn nl-btn--secondary eh__danger" @click="emit('delete')">
          {{ bilingual('刪除', 'Delete') }}
        </button>
        <button
          type="button"
          class="nl-btn nl-btn--primary"
          :disabled="!canSave || saving"
          @click="emit('save')"
        >
          {{ saving ? bilingual('儲存中…', 'Saving') : bilingual('儲存', 'Save') }}
        </button>
      </div>
    </div>
    <nav class="eh__tabs" :aria-label="bilingual('條目分頁', 'Entry tabs')">
      <RouterLink
        v-for="item in tabs"
        :key="item.key"
        :to="item.to"
        class="eh__tab"
        :aria-current="item.key === tab ? 'page' : undefined"
      >
        {{ item.label }}
      </RouterLink>
    </nav>
  </header>
</template>

<style scoped>
.eh {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: var(--space-6) var(--space-6) 0;
  border-bottom: 1px solid var(--border);
}
.eh__top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px;
}
/* In a narrow panel the buttons take a row of their own, so the title keeps readable lines. */
.eh__title { flex: 1 1 260px; display: flex; flex-direction: column; gap: 4px; min-width: 0; overflow-wrap: anywhere; }
.eh__crumb { margin: 0; font-size: 12px; line-height: 16px; color: var(--ink-muted); }
.eh__name { display: flex; align-items: center; gap: 10px; }
.eh__h1 { min-width: 0; margin: 0; font-size: 22px; line-height: 30px; font-weight: 600; color: var(--ink); }
.eh__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.eh__mention { font-family: var(--font-mono); font-size: 11px; line-height: 16px; color: var(--ink-muted); }
.eh__mark { font-size: 12px; line-height: 16px; color: var(--ink-muted); }
.eh__hint { font-size: 12px; line-height: 16px; color: var(--ink-muted); }
.eh__conflict { font-size: 12px; line-height: 16px; color: var(--danger); }
.eh__actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; flex: 0 1 auto; min-width: 0; margin-left: auto; }
.eh__copied { font-size: 12px; line-height: 16px; color: var(--ink-muted); }
.eh__danger { color: var(--danger); }
.eh__tabs { display: flex; gap: 20px; }
.eh__tab {
  padding: 8px 0;
  font-size: 14px;
  line-height: 20px;
  color: var(--ink-muted);
  text-decoration: none;
}
.eh__tab[aria-current='page'] {
  color: var(--ink);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-thickness: 2px;
  text-underline-offset: 8px;
}
.eh__tab:hover { color: var(--ink); }
</style>
