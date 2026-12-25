<script setup lang="ts">
import { computed, onMounted, useId } from 'vue'
import type { RulesetOrigin } from '@/api/calendar'
import { dateRulesetId, type DateOptions } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { useCalendarStore } from '@/stores/calendar'
import { useRulesetName } from '@/timeline/rulesetName'
import { useToastStore } from '@/stores/toast'

const props = defineProps<{ options: DateOptions; disabled?: boolean }>()
const emit = defineEmits<{ 'update:options': [options: DateOptions] }>()

const label = useLabel()
const nameOf = useRulesetName()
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
  <div class="nl-field">
    <label class="nl-label" :for="selectId">{{ label('曆法', 'Calendar') }}</label>
    <select :id="selectId" v-model="model" class="nl-input" :disabled="disabled">
      <option v-for="ruleset in calendar.rulesets" :key="ruleset.id" :value="ruleset.id">
        {{ nameOf(ruleset) }} · {{ originLabel(ruleset.origin) }}
      </option>
      <option v-if="missing" :value="selected">{{ label('曆法遺失', 'Calendar missing') }}</option>
    </select>
  </div>
</template>
