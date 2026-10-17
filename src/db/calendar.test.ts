import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isGregorianLeap, validateDatetime, type DateTimeParts, type Ruleset, type Violation } from './calendar'

interface Vectors {
  rulesets: Record<string, Ruleset>
  cases: { name: string; ruleset: string; parts: DateTimeParts; violations: Violation[] }[]
}

const vectors: Vectors = JSON.parse(readFileSync(join(process.cwd(), 'src/db/calendar-vectors.json'), 'utf8'))

describe('validateDatetime', () => {
  it.each(vectors.cases.map((c) => [c.name, c] as const))('matches the shared vector: %s', (_, c) => {
    expect(validateDatetime(vectors.rulesets[c.ruleset], c.parts)).toEqual(c.violations)
  })

  it('keeps the shared vector count', () => {
    expect(vectors.cases.length).toBeGreaterThanOrEqual(30)
  })

  it('uses the same Gregorian ruleset as the backend fixture', () => {
    expect(vectors.rulesets.gregorian.months.map((m) => m.days)).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])
    expect(vectors.rulesets.gregorian.leap).toBe('gregorian')
  })
})

describe('isGregorianLeap', () => {
  it('applies the 4, 100, 400 rule to negative years too', () => {
    for (const year of [1600, 2000, 2024, 0, -4, -400]) expect(isGregorianLeap(year), `${year}`).toBe(true)
    for (const year of [1900, 2100, 2023, -100, -3]) expect(isGregorianLeap(year), `${year}`).toBe(false)
  })
})
