import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  createRuleset,
  deleteRuleset,
  listRulesets,
  reorderRulesets,
  updateRuleset,
  type EffectiveRuleset,
  type RulesetInput,
} from '@/api/calendar'

/** Rulesets visible to this window. Every write reloads the list, so the backend stays the source of truth. */
export const useCalendarStore = defineStore('calendar', () => {
  const rulesets = ref<EffectiveRuleset[]>([])

  async function load() {
    rulesets.value = await listRulesets()
  }

  async function create(input: RulesetInput) {
    const created = await createRuleset(input)
    await load()
    return created
  }

  async function update(id: string, input: RulesetInput) {
    const updated = await updateRuleset(id, input)
    await load()
    return updated
  }

  async function remove(id: string) {
    await deleteRuleset(id)
    await load()
  }

  async function reorder(ids: string[]) {
    await reorderRulesets(ids)
    await load()
  }

  return { rulesets, load, create, update, remove, reorder }
})
