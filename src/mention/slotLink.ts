import type { SlotValue } from '@/api/mention'
import type { SlotKind } from '@/api/world'
import type { Ruleset } from '@/db/calendar'
import { DEFAULT_RULESET_ID, dateRulesetId, dateSummary, isEmptyValue, parseOptions, parseValue, summarizeValue, type DateValue } from '@/db/slots'

/** Kinds whose value a slot link shows. The others hold several values or other mentions. */
export const SLOT_LINK_KINDS: readonly SlotKind[] = ['TEXT', 'NUMBER', 'DATE', 'SELECT']

/**
 * What a slot link shows, formatted as on the entry page. An empty value shows the field's name, marked `empty`. Null for
 * a kind it does not cover. A date's ruleset falls back to Gregorian; before any ruleset is loaded the month is a number.
 */
export function slotLinkText(slot: SlotValue, rulesets: readonly Ruleset[]): { text: string; empty: boolean } | null {
  if (!SLOT_LINK_KINDS.includes(slot.kind)) return null
  const options = parseOptions(slot.kind, slot.optionsJson)
  const value = parseValue(slot.kind, options, slot.valueJson)
  if (isEmptyValue(slot.kind, value)) return { text: slot.name, empty: true }
  const text = slot.kind === 'DATE' ? dateText(value as DateValue, dateRulesetId(options), rulesets) : summarizeValue(slot.kind, options, value, {})
  return text.trim() === '' ? { text: slot.name, empty: true } : { text, empty: false }
}

function dateText(value: DateValue, id: string, rulesets: readonly Ruleset[]): string {
  return dateSummary(value, rulesets.find((r) => r.id === id) ?? rulesets.find((r) => r.id === DEFAULT_RULESET_ID))
}
