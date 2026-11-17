<script setup lang="ts">
import { computed } from 'vue'
import { useLabel } from '@/i18n/label'
import type { ImageOptions, Value } from '@/db/slots'
import type { FieldProps } from '../types'
import UiButton from '@/ui/UiButton.vue'
import UiImageBox from '@/ui/UiImageBox.vue'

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
      <UiImageBox :label="fileName(path)" :width="96" :height="72" />
      <UiButton
        v-if="!disabled"
        :id="index === 0 ? inputId : undefined"
        variant="ghost"
        :aria-label="`${bilingual('移除圖片', 'Remove image')} ${fileName(path)}`"
        :aria-invalid="index === 0 && invalid ? 'true' : undefined"
        @click="remove(path)"
      >
        {{ bilingual('移除', 'Remove') }}
      </UiButton>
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
      <UiImageBox :label="bilingual('尚無圖片', 'No image')" :width="96" :height="72" disabled />
    </div>
    <p :id="helpId" class="nl-image__help">{{ bilingual('圖片匯入尚未支援', 'Image import is not supported yet') }}</p>
  </div>
</template>

<style scoped>
.nl-image { display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--cat-space-3); }
.nl-image:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: 2px; }
.nl-image__item { display: flex; flex-direction: column; align-items: flex-start; gap: var(--cat-space-2); }
.nl-image__help { margin: 0; color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-sans); }
</style>
