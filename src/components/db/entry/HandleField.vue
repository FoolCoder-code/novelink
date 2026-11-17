<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import { setEntryHandle, setEntryHandleSync, type EffectiveEntry, type NameResult } from '@/api/world'
import { validateHandle } from '@/db/handle'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'
import UiHelp from '@/ui/UiHelp.vue'
import UiInput from '@/ui/UiInput.vue'
import UiSwitch from '@/ui/UiSwitch.vue'
import UiTag from '@/ui/UiTag.vue'

const props = withDefaults(
  defineProps<{
    entryId: string
    handle: string
    handleSync?: boolean
    handleConflict?: boolean
    readonly?: boolean
    /** Bumped by the parent when a name commit fell back on the handle. */
    warnTick?: number
  }>(),
  { handleSync: false, handleConflict: false, readonly: false, warnTick: 0 },
)
const emit = defineEmits<{ changed: [entry: EffectiveEntry] }>()

const bilingual = useLabel()
const genericError = () => bilingual('操作失敗，請再試一次', 'Operation failed, please try again')

const toast = useToastStore()
const inputId = `${useId()}-handle`
const syncId = `${useId()}-sync`
const syncLabelId = `${useId()}-sync-label`
const text = ref(props.handle)
const busy = ref(false)
const invalid = ref(false)

watch(
  () => props.handle,
  (handle) => {
    text.value = handle
  },
)

// Runs after the parent has pushed the new handle, so the restore reads the stored value.
watch(
  () => props.warnTick,
  (tick, previous) => {
    if (tick === previous) return
    invalid.value = true
    restore()
  },
  { flush: 'post' },
)

function restore() {
  text.value = props.handle
}

// Reverts the field to the stored handle and flags it when the backend fell back or refused.
function applyResult(result: NameResult) {
  text.value = result.entry.handle
  invalid.value = Boolean(result.warning)
  emit('changed', result.entry)
  if (result.warning) toast.push(result.warning, 'error')
}

async function commit() {
  if (busy.value || props.readonly || props.handleSync) return
  const value = text.value.trim().normalize('NFC')
  if (value === props.handle) {
    restore()
    return
  }
  const problem = validateHandle(value)
  if (problem) {
    invalid.value = true
    toast.push(problem, 'error')
    restore()
    return
  }
  busy.value = true
  try {
    const entry = await setEntryHandle(props.entryId, value)
    invalid.value = false
    text.value = entry.handle
    emit('changed', entry)
    toast.push(bilingual('代號已更新', 'Handle updated'), 'info')
  } catch (e) {
    invalid.value = true
    toast.pushError(e, genericError())
    restore()
  } finally {
    busy.value = false
  }
}

async function toggleSync() {
  if (busy.value || props.readonly) return
  busy.value = true
  try {
    applyResult(await setEntryHandleSync(props.entryId, !props.handleSync))
  } catch (e) {
    toast.pushError(e, genericError())
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="hf">
    <label class="hf__label" :for="inputId">{{ bilingual('代號', 'Handle') }}</label>
    <div class="hf__field">
      <span class="hf__at" aria-hidden="true">@</span>
      <UiInput
        :id="inputId"
        v-model="text"
        class="hf__input"
        :readonly="readonly"
        :disabled="busy || handleSync"
        :invalid="invalid"
        @input="invalid = false"
        @blur="commit"
        @keydown.enter="commit"
        @keydown.esc="restore"
      />
    </div>
    <div class="hf__sync">
      <UiSwitch
        :id="syncId"
        :model-value="handleSync"
        :aria-labelledby="syncLabelId"
        :disabled="readonly || busy"
        @update:model-value="toggleSync"
      />
      <span :id="syncLabelId" class="hf__sync-label">{{ bilingual('代號跟隨名稱', 'Handle follows name') }}</span>
    </div>
    <UiHelp v-if="readonly">{{ bilingual('代號由群組決定', 'The handle is set by the group') }}</UiHelp>
    <div v-if="handleConflict" class="hf__conflict">
      <UiTag tone="danger">{{ bilingual('代號衝突', 'Handle conflict') }}</UiTag>
      <UiHelp>{{ bilingual('群組有另一個條目使用相同代號，請改名', 'Another entry in the group uses this handle. Rename it.') }}</UiHelp>
    </div>
  </div>
</template>

<style scoped>
.hf { display: grid; gap: var(--cat-space-2); min-width: 0; }
.hf__label { font: 500 var(--cat-text-sm) / 1.4 var(--cat-font-sans); color: var(--cat-ink); }
.hf__field { display: flex; align-items: center; gap: var(--cat-space-1); width: 100%; }
.hf__at { font: 400 var(--cat-text-sm) / 1 var(--cat-font-mono); color: var(--cat-sub); }
.hf__input { flex: 1 1 auto; min-width: 0; }
.hf__sync { display: flex; align-items: center; gap: var(--cat-space-2); }
.hf__sync-label { font: 400 var(--cat-text-md) / 1.3 var(--cat-font-sans); color: var(--cat-ink); }
.hf__conflict { display: grid; justify-items: start; gap: var(--cat-space-1); }
</style>
