<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import { setEntryName, type EffectiveEntry } from '@/api/world'
import { useLabel } from '@/i18n/label'
import { useToastStore } from '@/stores/toast'

const props = withDefaults(defineProps<{ entryId: string; name: string; readonly?: boolean }>(), {
  readonly: false,
})
// The warning concerns the derived handle; the parent flags the handle field with it.
const emit = defineEmits<{ changed: [entry: EffectiveEntry, warning: string | null] }>()

const bilingual = useLabel()
const genericError = () => bilingual('操作失敗，請再試一次', 'Operation failed, please try again')

const toast = useToastStore()
const inputId = `${useId()}-name`
const text = ref(props.name)
const busy = ref(false)
const invalid = ref(false)

watch(
  () => props.name,
  (name) => {
    text.value = name
  },
)

function restore() {
  text.value = props.name
}

// Names may repeat, so an empty or duplicate name is valid; only the handle can be refused.
async function commit() {
  if (busy.value || props.readonly) return
  const value = text.value.trim().normalize('NFC')
  if (value === props.name) {
    restore()
    return
  }
  busy.value = true
  try {
    const result = await setEntryName(props.entryId, value)
    invalid.value = false
    text.value = result.entry.name
    emit('changed', result.entry, result.warning ?? null)
    if (result.warning) toast.push(result.warning, 'error')
  } catch (e) {
    invalid.value = true
    toast.pushError(e, genericError())
    restore()
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="nf">
    <label class="nl-label" :for="inputId">{{ bilingual('名稱', 'Name') }}</label>
    <input
      :id="inputId"
      v-model="text"
      type="text"
      class="nl-input nf__input"
      :readonly="readonly"
      :disabled="busy"
      :aria-invalid="invalid ? 'true' : undefined"
      @input="invalid = false"
      @blur="commit"
      @keydown.enter="commit"
      @keydown.esc="restore"
    />
  </div>
</template>

<style scoped>
.nf {
  display: grid;
  gap: var(--space-2);
  min-width: 0;
}
.nf :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.nf__input {
  max-width: 360px;
  min-width: 0;
}
.nf__input[readonly] {
  background: var(--surface-0);
  color: var(--ink-muted);
}
.nf__input[aria-invalid='true'] {
  border-color: var(--danger);
}
</style>
