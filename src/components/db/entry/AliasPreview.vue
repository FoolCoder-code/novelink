<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import ImagePlaceholder from '@/components/db/ImagePlaceholder.vue'
import { listAliasOptions, type AliasKind, type AliasOption } from '@/api/timeline'

const props = withDefaults(defineProps<{ entryId: string; version?: number }>(), { version: 0 })

const KIND_LABEL: Record<AliasKind, string> = {
  entry: '條目別名 Entry alias',
  relation: '關係別名 Relation alias',
}
const uid = useId()
const options = ref<AliasOption[]>([])

watch(
  () => [props.entryId, props.version] as const,
  async ([id]) => {
    const list = await listAliasOptions(id)
    if (props.entryId === id) options.value = list
  },
  { immediate: true },
)
</script>

<template>
  <section class="ap" :aria-labelledby="`${uid}-title`">
    <h2 :id="`${uid}-title`" class="ap__title">可用於引用的別名 Aliases available for @-mentions</h2>
    <p v-if="options.length === 0" class="nl-help">尚無別名</p>
    <ul v-else class="ap__list">
      <li v-for="option in options" :key="option.id" class="ap__item">
        <span class="ap__text">@{{ option.text }}</span>
        <span class="nl-tag">{{ KIND_LABEL[option.kind] }}</span>
      </li>
    </ul>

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
.ap__list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.ap__item {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.ap__text {
  color: var(--ink);
}
.ap__gallery {
  display: grid;
  justify-items: start;
  gap: var(--space-2);
}
</style>
