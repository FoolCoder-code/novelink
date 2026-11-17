<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import type { EntrySource } from '@/api/world'
import { colorVar } from '@/db/entityVisual'
import UiButton from '@/ui/UiButton.vue'
import UiShapeMark from '@/ui/UiShapeMark.vue'
import UiTabLinks from '@/ui/UiTabLinks.vue'
import UiTag from '@/ui/UiTag.vue'
import { useLabel } from '@/i18n/label'
import OriginBadge from '@/ui/UiOriginBadge.vue'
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
const COPIED_MS = 2000
const route = useRoute()
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | null = null

const prefix = computed(() => (route.path.startsWith('/group') ? '/group/db' : '/db'))
const base = computed(() => `${prefix.value}/${props.typeId}/${props.entryId}`)
const tabs = computed(() => [
  { id: 'profile' as const, label: bilingual('資料', 'Profile'), to: base.value },
  { id: 'relations' as const, label: bilingual('關係與別名', 'Relations & aliases'), to: `${base.value}/relations` },
  { id: 'appearances' as const, label: bilingual('出現章節', 'Appearances'), to: `${base.value}/appearances` },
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
          <UiShapeMark :shape="typeShape" :color="colorVar(typeColor)" :size="22" />
          <h1 class="eh__h1">{{ entryName }}</h1>
        </div>
        <div class="eh__meta">
          <UiTag>
            <UiShapeMark :shape="typeShape" :color="colorVar(typeColor)" :size="12" />
            {{ typeName }}
          </UiTag>
          <span class="eh__mention">{{ mention }}</span>
          <span v-if="handleConflict" class="eh__conflict">{{ bilingual('代號衝突', 'Handle conflict') }}</span>
          <OriginBadge v-if="source === 'group'" origin="group" />
          <span v-else-if="sourceMark" class="eh__mark">{{ sourceMark }}</span>
        </div>
      </div>
      <div class="eh__actions">
        <span class="eh__copied" role="status" aria-live="polite">{{ copied ? bilingual('已複製', 'Copied') : '' }}</span>
        <UiButton @click="copyMention">{{ bilingual('複製引用', 'Copy @') }}</UiButton>
        <UiButton v-if="deletable" class="eh__danger" @click="emit('delete')">
          {{ bilingual('刪除', 'Delete') }}
        </UiButton>
        <UiButton variant="primary" :disabled="!canSave || saving" @click="emit('save')">
          {{ saving ? bilingual('儲存中…', 'Saving') : bilingual('儲存', 'Save') }}
        </UiButton>
      </div>
    </div>
    <UiTabLinks class="eh__tabs" :links="tabs" :current="tab" :label="bilingual('條目分頁', 'Entry tabs')" />
  </header>
</template>

<style scoped>
.eh { display: flex; flex-direction: column; gap: var(--cat-space-3); padding: var(--cat-space-6) var(--cat-space-6) 0; border-bottom: 1px solid var(--cat-line); }
.eh__top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--cat-space-4); }
.eh__title { display: flex; flex-direction: column; gap: var(--cat-space-1); min-width: 0; }
.eh__crumb { margin: 0; font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-sans); color: var(--cat-sub); }
.eh__name { display: flex; align-items: center; gap: var(--cat-space-3); min-width: 0; }
.eh__h1 { margin: 0; font: 700 22px / 30px var(--cat-font-sans); color: var(--cat-ink); overflow-wrap: anywhere; }
.eh__meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cat-space-2); }
.eh__mention { font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-mono); color: var(--cat-sub); }
.eh__mark { font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-sans); color: var(--cat-sub); }
.eh__conflict { font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-sans); color: var(--cat-danger); }
.eh__actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cat-space-2); flex: none; }
.eh__copied { font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-sans); color: var(--cat-sub); }
.eh__danger { color: var(--cat-danger); }
</style>
