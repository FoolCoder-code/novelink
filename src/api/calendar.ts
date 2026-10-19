import { call } from './ipc'
import type { DateTimeParts, Ruleset, Violation } from '@/db/calendar'

export type { DateTimeParts, LeapRule, Month, Ruleset, Violation } from '@/db/calendar'

export type RulesetOrigin = 'builtin' | 'group' | 'project'

export interface EffectiveRuleset extends Ruleset {
  origin: RulesetOrigin
  /** Derived by the server: the hours in a common year. Custom calendars have no leap years. */
  yearHours: number
}

export interface RulesetInput {
  name: string
  hoursPerDay: number
  minutesPerHour: number
  offsetHours: number
  months: { name: string; days: number }[]
}

export function listRulesets(): Promise<EffectiveRuleset[]> {
  return call<EffectiveRuleset[]>('calendar_rulesets_list')
}

export function createRuleset(input: RulesetInput): Promise<EffectiveRuleset> {
  return call<EffectiveRuleset>('calendar_ruleset_create', { input })
}

export function updateRuleset(id: string, input: RulesetInput): Promise<EffectiveRuleset> {
  return call<EffectiveRuleset>('calendar_ruleset_update', { id, input })
}

export function deleteRuleset(id: string): Promise<void> {
  return call<void>('calendar_ruleset_delete', { id })
}

export function reorderRulesets(ids: string[]): Promise<void> {
  return call<void>('calendar_rulesets_reorder', { ids })
}

export function validateDatetime(rulesetId: string, parts: DateTimeParts): Promise<Violation[]> {
  return call<Violation[]>('calendar_validate', { rulesetId, parts })
}
