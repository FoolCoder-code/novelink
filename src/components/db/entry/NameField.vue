<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import {
  clearEntryNameOverride,
  setEntryName,
  setEntryNameOverride,
  type EffectiveEntry,
  type EntrySource,
} from '@/api/world'
import { useLabel } from '@/i18n/label'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import OriginBadge, { type Origin } from '@/components/OriginBadge.vue'

const props = withDefaults(defineProps<{ entryId: string; name: string; source?: EntrySource }>(), {
  source: 'own',
})
// The warning concerns the derived handle; the parent flags the handle field with it.
const emit = defineEmits<{ changed: [entry: EffectiveEntry, warning: string | null] }>()

const bilingual = useLabel()
const genericError = () => bilingual('操作失敗，請再試一次', 'Operation failed, please try again')

const toast = useToastStore()
const session = useSessionStore()
const inputId = `${useId()}-name`
const text = ref(props.name)
const busy = ref(false)
const invalid = ref(false)

// A group entry shows the group's name until the project overrides it.
const inherited = computed(() => props.source === 'group')
const overridden = computed(() => props.source === 'overridden')
const origin = computed<Origin>(() => {
  if (overridden.value) return 'overridden'
  if (inherited.value) return 'group'
  return session.scope === 'group' ? 'group' : 'project'
})
const current = computed(() => origin.value === session.scope)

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
  if (busy.value || inherited.value) return
  const value = text.value.trim().normalize('NFC')
  if (value === props.name) {
    restore()
    return
  }
  busy.value = true
  try {
    if (props.source === 'own') {
      const result = await setEntryName(props.entryId, value)
      invalid.value = false
      text.value = result.entry.name
      emit('changed', result.entry, result.warning ?? null)
      if (result.warning) toast.push(result.warning, 'error')
    } else {
      const entry = await setEntryNameOverride(props.entryId, value)
      invalid.value = false
      text.value = entry.name
      emit('changed', entry, null)
    }
  } catch (e) {
    invalid.value = true
    toast.pushError(e, genericError())
    restore()
  } finally {
    busy.value = false
  }
}

async function overrideName() {
  if (busy.value || !inherited.value) return
  busy.value = true
  try {
    emit('changed', await setEntryNameOverride(props.entryId, props.name), null)
  } catch (e) {
    toast.pushError(e, genericError())
  } finally {
    busy.value = false
  }
}

async function revertOverride() {
  if (busy.value || !overridden.value) return
  busy.value = true
  try {
    const entry = await clearEntryNameOverride(props.entryId)
    invalid.value = false
    text.value = entry.name
    emit('changed', entry, null)
  } catch (e) {
    toast.pushError(e, genericError())
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="nf">
    <div class="nf__head">
      <label class="nl-label" :for="inputId">{{ bilingual('名稱', 'Name') }}</label>
      <div class="nf__state">
        <OriginBadge :origin="origin" :current="current" />
        <button
          v-if="inherited"
          type="button"
          class="nl-btn nl-btn--secondary nl-btn--xs"
          :disabled="busy"
          @click="overrideName"
        >{{ bilingual('覆寫', 'Override') }}</button>
        <button
          v-else-if="overridden"
          type="button"
          class="nl-btn nl-btn--secondary nl-btn--xs"
          :disabled="busy"
          @click="revertOverride"
        >{{ bilingual('還原覆寫', 'Revert override') }}</button>
      </div>
    </div>
    <input
      :id="inputId"
      v-model="text"
      type="text"
      class="nl-input nf__input"
      :readonly="inherited"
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
  align-content: start;
  gap: var(--space-2);
  min-width: 0;
}
.nf__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.nf__state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.nf :focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.nf__input {
  width: 100%;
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
