<script setup lang="ts">
import { computed } from 'vue'
import { X } from 'lucide-vue-next'
import EntityShape from '@/components/db/EntityShape.vue'
import { useInterfaceLevel } from '@/composables/useInterfaceLevel'
import { useLabel } from '@/i18n/label'
import { pathText } from '@/utils/manuscriptText'
import type { EntryPreview } from './asideModel'

const props = defineProps<{ preview: EntryPreview; closable?: boolean; noScenes?: boolean }>()
const emit = defineEmits<{ close: []; open: [] }>()

const label = useLabel()
const { minimal } = useInterfaceLevel()

const firstText = computed(() =>
  props.preview.firstAppearance ? pathText(props.noScenes ? props.preview.firstAppearance.slice(0, -1) : props.preview.firstAppearance) : label('尚未出現', 'Not yet'),
)
const countText = computed(() => (props.preview.mentionCount === null ? '—' : `${props.preview.mentionCount}`))
</script>

<template>
  <section class="nl-aside__preview" :aria-label="label('條目預覽', 'Entry preview')">
    <header class="nl-aside__title-row">
      <h2 class="nl-aside__title">{{ label('條目預覽', 'Entry preview') }}</h2>
      <button v-if="closable" type="button" class="nl-aside__close" :aria-label="label('關閉', 'Close')" @click="emit('close')">
        <X aria-hidden="true" />
      </button>
    </header>

    <article class="nl-aside__card">
      <div class="nl-aside__name-row">
        <EntityShape :shape="preview.shape" :color="preview.color" :size="12" />
        <h3 class="nl-aside__name">{{ preview.name }}</h3>
      </div>
      <span class="nl-tag nl-aside__type">
        <EntityShape :shape="preview.shape" :color="preview.color" :size="10" />
        {{ preview.typeName }}
      </span>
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
        <div v-if="!minimal && preview.aliases.length > 0" class="nl-aside__fact">
          <dt>{{ label('別名', 'Aliases') }}</dt>
          <dd>{{ preview.aliases.join('、') }}</dd>
        </div>
      </dl>
    </article>

    <footer class="nl-aside__footer">
      <button type="button" class="nl-btn nl-btn--secondary" :disabled="!preview.typeId" @click="emit('open')">
        {{ label('在設定庫開啟', 'Open in DB') }}
      </button>
    </footer>
  </section>
</template>

<style scoped>
.nl-aside__preview {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  font-family: var(--font-sans);
  color: var(--ink);
}

.nl-aside__title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.nl-aside__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.nl-aside__close {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-muted);
  cursor: pointer;
}

.nl-aside__close svg {
  width: 14px;
  height: 14px;
  stroke: currentColor;
  stroke-width: 1.5;
}

.nl-aside__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface-0);
}

.nl-aside__name-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nl-aside__name {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.nl-aside__type {
  align-self: flex-start;
  gap: 6px;
}

.nl-aside__summary {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 14px;
  line-height: 22px;
}

.nl-aside__facts {
  display: grid;
  gap: 6px;
  margin: 4px 0 0;
  font-size: 12px;
}

.nl-aside__fact {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.nl-aside__fact dt {
  color: var(--ink-muted);
}

.nl-aside__fact dd {
  margin: 0;
  text-align: right;
}

.nl-aside__footer {
  display: flex;
  justify-content: center;
}

.nl-aside__footer .nl-btn {
  flex: 1;
}

.nl-aside__close:focus-visible,
.nl-aside__footer .nl-btn:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
