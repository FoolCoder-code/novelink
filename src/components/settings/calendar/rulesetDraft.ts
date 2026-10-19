import type { EffectiveRuleset, RulesetInput } from '@/api/calendar'

export interface MonthDraft {
  name: string
  days: number | null
}

/** Editor state. Counts are null while the field is empty. */
export interface RulesetDraft {
  name: string
  hoursPerDay: number | null
  minutesPerHour: number | null
  offsetHours: number | null
  months: MonthDraft[]
}

/** Invalid field keys: `name`, `hoursPerDay`, `minutesPerHour`, `offsetHours`, `months`, `month.name.<index>`, `month.days.<index>`. */
export type DraftErrors = Set<string>

export function blankDraft(): RulesetDraft {
  return { name: '', hoursPerDay: 24, minutesPerHour: 60, offsetHours: 0, months: [] }
}

export function draftFrom(ruleset: EffectiveRuleset): RulesetDraft {
  return {
    name: ruleset.name,
    hoursPerDay: ruleset.hoursPerDay,
    minutesPerHour: ruleset.minutesPerHour,
    offsetHours: ruleset.offsetHours,
    months: ruleset.months.map((month) => ({ name: month.name, days: month.days })),
  }
}

/** Reads a count field. An empty or non-numeric value gives null. */
export function parseCount(raw: string): number | null {
  if (raw.trim() === '') return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function isCount(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value >= 1
}

/** Same bound as the backend's `MAX_OFFSET_HOURS`. */
const MAX_OFFSET_HOURS = 1_000_000_000_000

function isOffset(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && Math.abs(value) <= MAX_OFFSET_HOURS
}

export function validateDraft(draft: RulesetDraft): DraftErrors {
  const errors: DraftErrors = new Set()
  if (!draft.name.trim()) errors.add('name')
  if (!isCount(draft.hoursPerDay)) errors.add('hoursPerDay')
  if (!isCount(draft.minutesPerHour)) errors.add('minutesPerHour')
  if (!isOffset(draft.offsetHours)) errors.add('offsetHours')
  if (draft.months.length === 0) errors.add('months')
  draft.months.forEach((month, index) => {
    if (!month.name.trim()) errors.add(`month.name.${index}`)
    if (!isCount(month.days)) errors.add(`month.days.${index}`)
  })
  return errors
}

/** Null while the draft is invalid. Names are trimmed. */
export function toInput(draft: RulesetDraft): RulesetInput | null {
  const { hoursPerDay, minutesPerHour, offsetHours } = draft
  if (validateDraft(draft).size > 0 || !isCount(hoursPerDay) || !isCount(minutesPerHour) || !isOffset(offsetHours)) {
    return null
  }
  return {
    name: draft.name.trim(),
    hoursPerDay,
    minutesPerHour,
    offsetHours,
    months: draft.months.map((month) => ({ name: month.name.trim(), days: month.days ?? 0 })),
  }
}
