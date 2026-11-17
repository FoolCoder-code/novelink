<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import type { EntryPreview } from './asideModel'
import { colorVar } from '@/db/entityVisual'
import UiButton from '@/ui/UiButton.vue'
import UiIconButton from '@/ui/UiIconButton.vue'
import UiShapeMark from '@/ui/UiShapeMark.vue'
import UiTag from '@/ui/UiTag.vue'

const props = defineProps<{ preview: EntryPreview }>()
const emit = defineEmits<{ close: []; open: [] }>()

const label = useLabel()

const firstText = computed(() =>
  props.preview.firstAppearance ? props.preview.firstAppearance.join(' / ') : label('尚未出現', 'Not yet'),
)
const countText = computed(() => (props.preview.mentionCount === null ? '—' : `${props.preview.mentionCount}`))
</script>

<template>
  <section class="nl-aside__preview" :aria-label="label('條目預覽', 'Entry preview')">
    <header class="nl-aside__title-row">
      <h2 class="nl-aside__title">{{ label('條目預覽', 'Entry preview') }}</h2>
      <UiIconButton class="nl-aside__close" icon="close" :label="label('關閉', 'Close')" @click="emit('close')" />
    </header>

    <article class="nl-aside__card">
      <div class="nl-aside__name-row">
        <UiShapeMark :shape="preview.shape" :color="colorVar(preview.color)" :size="12" />
        <h3 class="nl-aside__name">{{ preview.name }}</h3>
      </div>
      <UiTag class="nl-aside__type">
        <UiShapeMark :shape="preview.shape" :color="colorVar(preview.color)" :size="10" />
        {{ preview.typeName }}
      </UiTag>
      <p v-if="preview.summary" class="nl-aside__summary">{{ preview.summary }}</p>
      <dl class="nl-aside__facts">
        <div class="nl-aside__fact">
          <dt>{{ label('首次出現', 'First appearance') }}</dt>
          <dd>{{ firstText }}</dd>
        </div>
        <div class="nl-aside__fact">
          <dt>{{ label('出現次數', 'Appearances') }}</dt>
          <dd>{{ countText }}</dd>
        </div>
        <div v-if="preview.aliases.length > 0" class="nl-aside__fact">
          <dt>{{ label('別名', 'Aliases') }}</dt>
          <dd>{{ preview.aliases.join('、') }}</dd>
        </div>
      </dl>
    </article>

    <footer class="nl-aside__footer">
      <UiButton :disabled="!preview.typeId" @click="emit('open')">{{ label('在設定庫開啟', 'Open in DB') }}</UiButton>
    </footer>
  </section>
</template>

<style scoped>
.nl-aside__preview { display: flex; flex-direction: column; gap: var(--cat-space-3); padding: var(--cat-space-4); font-family: var(--cat-font-sans); color: var(--cat-ink); }
.nl-aside__title-row { display: flex; align-items: center; justify-content: space-between; gap: var(--cat-space-2); }
.nl-aside__title { margin: 0; font: 700 var(--cat-text-md) / 1.3 var(--cat-font-sans); }
.nl-aside__card { display: flex; flex-direction: column; gap: var(--cat-space-2); padding: var(--cat-space-3); border: 1px solid var(--cat-ink); border-radius: var(--cat-radius); background: var(--cat-panel); }
.nl-aside__name-row { display: flex; align-items: center; gap: var(--cat-space-2); }
.nl-aside__name { margin: 0; font: 700 var(--cat-text-lg) / 1.3 var(--cat-font-sans); overflow-wrap: anywhere; }
.nl-aside__type { align-self: flex-start; }
.nl-aside__summary { margin: 0; font: 400 var(--cat-text-md) / 1.6 var(--cat-font-serif); }
.nl-aside__facts { display: grid; gap: var(--cat-space-1); margin: var(--cat-space-1) 0 0; font: 400 var(--cat-text-sm) / 1.4 var(--cat-font-sans); }
.nl-aside__fact { display: flex; justify-content: space-between; gap: var(--cat-space-3); }
.nl-aside__fact dt { flex: none; color: var(--cat-sub); }
.nl-aside__fact dd { margin: 0; min-width: 0; text-align: right; overflow-wrap: anywhere; }
.nl-aside__footer { display: flex; justify-content: center; }
.nl-aside__footer > * { flex: 1; }
</style>
