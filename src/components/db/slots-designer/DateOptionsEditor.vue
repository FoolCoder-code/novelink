<script setup lang="ts">
import { computed, onMounted, useId } from 'vue'
import type { RulesetOrigin } from '@/api/calendar'
import { dateRulesetId, type DateOptions } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useCalendarStore } from '@/stores/calendar'
import { useToastStore } from '@/stores/toast'
import UiField from '@/ui/UiField.vue'
import UiSelect from '@/ui/UiSelect.vue'

const props = defineProps<{ options: DateOptions; disabled?: boolean }>()
const emit = defineEmits<{ 'update:options': [options: DateOptions] }>()

const label = useLabel()
const calendar = useCalendarStore()
const toast = useToastStore()
const selectId = useId()

const selected = computed(() => dateRulesetId(props.options))
const missing = computed(() => calendar.rulesets.length > 0 && !calendar.rulesets.some((r) => r.id === selected.value))

const model = computed({
  get: () => selected.value,
  set: (rulesetId: string) => {
    if (!props.disabled) emit('update:options', { rulesetId })
  },
})

function originLabel(origin: RulesetOrigin): string {
  if (origin === 'builtin') return label('內建', 'Built-in')
  return origin === 'group' ? label('群組', 'Group') : label('專案', 'Project')
}

async function loadRulesets() {
  try {
    await calendar.load()
  } catch (error) {
    toast.pushError(error)
  }
}

onMounted(() => {
  if (calendar.rulesets.length === 0) void loadRulesets()
})
</script>

<template>
  <UiField :label="label('曆法', 'Calendar')" :for="selectId">
    <UiSelect :id="selectId" v-model="model" :disabled="disabled">
      <option v-for="ruleset in calendar.rulesets" :key="ruleset.id" :value="ruleset.id">
        {{ ruleset.name }} · {{ originLabel(ruleset.origin) }}
      </option>
      <option v-if="missing" :value="selected">{{ label('曆法遺失', 'Calendar missing') }}</option>
    </UiSelect>
  </UiField>
</template>
