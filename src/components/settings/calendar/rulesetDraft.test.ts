import { describe, expect, it } from 'vitest'
import type { EffectiveRuleset } from '@/api/calendar'
import { blankDraft, draftFrom, parseCount, toInput, validateDraft, type RulesetDraft } from './rulesetDraft'

const valid: RulesetDraft = { offsetHours: 0,
  name: ' Tide ',
  hoursPerDay: 20,
  minutesPerHour: 50,
  months: [{ name: ' Ebb ', days: 30 }],
}

describe('validateDraft', () => {
  it('accepts a complete draft', () => {
    expect([...validateDraft(valid)]).toEqual([])
  })

  it('flags empty name, empty counts and no months', () => {
    const errors = validateDraft({ ...blankDraft(), name: '  ', hoursPerDay: null, minutesPerHour: 0 })
    expect([...errors].sort()).toEqual(['hoursPerDay', 'minutesPerHour', 'months', 'name'])
  })

  it('flags each month with an empty name or a non-integer day count', () => {
    const errors = validateDraft({
      ...valid,
      months: [
        { name: '', days: 30 },
        { name: 'M2', days: 1.5 },
      ],
    })
    expect([...errors].sort()).toEqual(['month.days.1', 'month.name.0'])
  })
})

describe('toInput', () => {
  it('trims names and returns the backend input', () => {
    expect(toInput(valid)).toEqual({
      name: 'Tide',
      offsetHours: 0,
      hoursPerDay: 20,
      minutesPerHour: 50,
      months: [{ name: 'Ebb', days: 30 }],
    })
  })

  it('returns null while the draft is invalid', () => {
    expect(toInput({ ...valid, months: [] })).toBeNull()
    expect(toInput({ ...valid, hoursPerDay: null })).toBeNull()
  })
})

describe('draftFrom', () => {
  it('copies a ruleset without sharing month objects', () => {
    const ruleset: EffectiveRuleset = { offsetHours: 0, yearHours: 0,
      id: 'r1',
      name: 'Tide',
      hoursPerDay: 20,
      minutesPerHour: 50,
      months: [{ name: 'Ebb', days: 30 }],
      leap: 'none',
      origin: 'project',
    }
    const draft = draftFrom(ruleset)
    draft.months[0]!.days = 99
    expect(ruleset.months[0]!.days).toBe(30)
    expect(draft.name).toBe('Tide')
  })
})

describe('parseCount', () => {
  it('reads numbers and gives null for empty or non-numeric input', () => {
    expect(parseCount('12')).toBe(12)
    expect(parseCount('-3')).toBe(-3)
    expect(parseCount(' ')).toBeNull()
    expect(parseCount('abc')).toBeNull()
  })
})

describe('offset validation', () => {
  it('flags an offset that is empty, fractional or beyond a trillion hours', () => {
    expect([...validateDraft({ ...valid, offsetHours: null })]).toEqual(['offsetHours'])
    expect([...validateDraft({ ...valid, offsetHours: 1.5 })]).toEqual(['offsetHours'])
    expect([...validateDraft({ ...valid, offsetHours: 1_000_000_000_001 })]).toEqual(['offsetHours'])
  })

  it('accepts a negative offset up to a trillion hours in either direction', () => {
    expect([...validateDraft({ ...valid, offsetHours: -1_000_000_000_000 })]).toEqual([])
    expect(toInput({ ...valid, offsetHours: -40 })?.offsetHours).toBe(-40)
  })

  it('returns null from toInput while the offset is empty', () => {
    expect(toInput({ ...valid, offsetHours: null })).toBeNull()
  })
})
