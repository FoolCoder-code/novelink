<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import { setEntryHandle, type EffectiveEntry } from '@/api/world'
import { validateHandle } from '@/db/handle'
import { useToastStore } from '@/stores/toast'

const props = withDefaults(
  defineProps<{ entryId: string; handle: string; handleConflict?: boolean; readonly?: boolean }>(),
  { handleConflict: false, readonly: false },
)
const emit = defineEmits<{ changed: [entry: EffectiveEntry] }>()

const GENERIC_ERROR = '操作失敗，請再試一次'

const toast = useToastStore()
const inputId = `${useId()}-handle`
const text = ref(props.handle)
const busy = ref(false)

watch(
  () => props.handle,
  (handle) => {
    text.value = handle
  },
)

function restore() {
  text.value = props.handle
}

async function commit() {
  if (busy.value || props.readonly) return
  const value = text.value.trim().normalize('NFC')
  if (value === props.handle) {
    restore()
    return
  }
  const problem = validateHandle(value)
  if (problem) {
    toast.push(problem, 'error')
    restore()
    return
  }
  busy.value = true
  try {
    const entry = await setEntryHandle(props.entryId, value)
    text.value = entry.handle
    emit('changed', entry)
    toast.push('代號已更新', 'info')
  } catch (e) {
    toast.pushError(e, GENERIC_ERROR)
    restore()
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="hf">
    <label class="nl-label" :for="inputId">代號 Handle</label>
    <div class="hf__field">
      <span class="hf__at" aria-hidden="true">@</span>
      <input
        :id="inputId"
        v-model="text"
        type="text"
        class="nl-input hf__input"
        :readonly="readonly"
        :disabled="busy"
        @blur="commit"
        @keydown.enter="commit"
        @keydown.esc="restore"
      />
    </div>
    <p v-if="readonly" class="nl-help">這是群組條目的代號，請在群組中修改</p>
    <div v-if="handleConflict" class="hf__conflict">
      <span class="nl-tag">代號衝突 Handle conflict</span>
      <p class="nl-help">群組有另一個條目使用相同代號，請改名</p>
    </div>
  </div>
</template>

<style scoped>
.hf {
  display: grid;
  gap: var(--space-2);
  min-width: 0;
}
.hf :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.hf__field {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  max-width: 360px;
}
.hf__at {
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  color: var(--ink-muted);
}
.hf__input {
  flex: 1 1 auto;
  min-width: 0;
}
.hf__input[readonly] {
  background: var(--surface-0);
  color: var(--ink-muted);
}
.hf__conflict {
  display: grid;
  justify-items: start;
  gap: var(--space-1);
}
</style>
