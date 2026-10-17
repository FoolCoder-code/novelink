<script setup lang="ts">
import { computed } from 'vue'
import ImagePlaceholder from '@/components/db/ImagePlaceholder.vue'
import { useLabel } from '@/i18n/label'
import type { ImageOptions, Value } from '@/db/slots'
import type { FieldProps } from '../types'

const props = defineProps<FieldProps>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()
const bilingual = useLabel()

const paths = computed(() => {
  const raw = props.modelValue
  const list = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? (raw as unknown[]) : []
  return list.filter((item): item is string => typeof item === 'string' && item !== '')
})

const helpId = computed(() => `${props.inputId}-help`)

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

function remove(path: string) {
  if (props.disabled) return
  if ((props.options as ImageOptions).multiple) {
    emit('update:modelValue', paths.value.filter((item) => item !== path))
  } else {
    emit('update:modelValue', null)
  }
}
</script>

<template>
  <div v-if="paths.length > 0" class="nl-image">
    <div v-for="(path, index) in paths" :key="path" class="nl-image__item">
      <ImagePlaceholder :label="fileName(path)" :width="96" :height="72" radius="var(--radius-md)" />
      <button
        v-if="!disabled"
        :id="index === 0 ? inputId : undefined"
        type="button"
        class="nl-btn nl-btn--xs nl-btn--ghost"
        :aria-label="`${bilingual('移除圖片', 'Remove image')} ${fileName(path)}`"
        :aria-invalid="index === 0 && invalid ? 'true' : undefined"
        @click="remove(path)"
      >
        {{ bilingual('移除', 'Remove') }}
      </button>
    </div>
  </div>
  <div
    v-else
    :id="inputId"
    class="nl-image"
    tabindex="0"
    :aria-label="ariaLabel"
    aria-disabled="true"
    :aria-invalid="invalid ? 'true' : undefined"
    :aria-describedby="helpId"
  >
    <div class="nl-image__item">
      <ImagePlaceholder :label="bilingual('尚無圖片', 'No image')" :width="96" :height="72" radius="var(--radius-md)" disabled />
    </div>
    <p :id="helpId" class="nl-image__help">{{ bilingual('圖片匯入尚未支援', 'Image import is not supported yet') }}</p>
  </div>
</template>

<style scoped>
.nl-image {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  border-radius: var(--radius-md);
}
.nl-image:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.nl-image__item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.nl-image__help {
  margin: 0;
  color: var(--ink-muted);
  font-size: 12px;
}
</style>
