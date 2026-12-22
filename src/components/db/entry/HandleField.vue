<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import { setEntryHandle, setEntryHandleSync, type EffectiveEntry, type NameResult } from '@/api/world'
import { validateHandle } from '@/db/handle'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'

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
    <label class="nl-label" :for="inputId">{{ bilingual('代號', 'Handle') }}</label>
    <div class="hf__field">
      <span class="hf__at" aria-hidden="true">@</span>
      <input
        :id="inputId"
        v-model="text"
        type="text"
        class="nl-input hf__input"
        :readonly="readonly"
        :disabled="busy || handleSync"
        :aria-invalid="invalid ? 'true' : undefined"
        @input="invalid = false"
        @blur="commit"
        @keydown.enter="commit"
        @keydown.esc="restore"
      />
      <div class="nl-switch">
        <button
          :id="syncId"
          type="button"
          role="switch"
          class="nl-switch__track"
          :aria-checked="handleSync ? 'true' : 'false'"
          :aria-labelledby="syncLabelId"
          :disabled="readonly || busy"
          @click="toggleSync"
        />
        <span :id="syncLabelId" class="hf__sync-label">{{ bilingual('代號跟隨名稱', 'Handle follows name') }}</span>
      </div>
    </div>
    <p v-if="readonly" class="nl-help">{{ bilingual('代號由群組決定', 'The handle is set by the group') }}</p>
    <div v-if="handleConflict" class="hf__conflict">
      <span class="nl-tag">{{ bilingual('代號衝突', 'Handle conflict') }}</span>
      <p class="nl-help">{{ bilingual('群組有另一個條目使用相同代號，請改名', 'Another entry in the group uses this handle. Rename it.') }}</p>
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
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1);
  width: 100%;
}
.hf__at {
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 16px;
  color: var(--ink-muted);
}
.hf__input {
  flex: 1 1 140px;
  min-width: 0;
}
.hf__input[readonly] {
  background: var(--surface-0);
  color: var(--ink-muted);
}
.hf__input[aria-invalid='true'] {
  border-color: var(--danger);
}
.hf__field .nl-switch {
  flex: none;
  margin-left: var(--space-2);
}
.hf__sync-label {
  font-size: 13px;
  white-space: nowrap;
  color: var(--ink);
}
.hf__conflict {
  display: grid;
  justify-items: start;
  gap: var(--space-1);
}
</style>
