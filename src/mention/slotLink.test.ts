import { describe, expect, it } from 'vitest'
import type { SlotValue } from '@/api/mention'
import { GREGORIAN } from '@/timeline/rulesetMath'
import type { Ruleset } from '@/db/calendar'
import { slotLinkText } from './slotLink'

const slot = (kind: SlotValue['kind'], valueJson: string | null, optionsJson: string | null = null): SlotValue => ({ name: '欄位', kind, optionsJson, valueJson })
const moons: Ruleset = { ...GREGORIAN, id: 'moons', months: [{ name: '霜月', days: 30 }, { name: '雪月', days: 30 }, { name: '花月', days: 30 }] }

describe('slotLinkText', () => {
  it('shows text, a number with its unit and a choice by its label', () => {
    expect(slotLinkText(slot('TEXT', '"劍聖"'), [])).toEqual({ text: '劍聖', empty: false })
    expect(slotLinkText(slot('NUMBER', '17', '{"unit":"歲"}'), [])).toEqual({ text: '17 歲', empty: false })
    expect(slotLinkText(slot('NUMBER', '1.5'), [])).toEqual({ text: '1.5', empty: false })
    expect(slotLinkText(slot('SELECT', '"c1"', '{"choices":[{"id":"c1","label":"正派"}]}'), [])).toEqual({ text: '正派', empty: false })
  })

  it('shows a date as its field does, with the month named by the ruleset', () => {
    expect(slotLinkText(slot('DATE', '{"year":417,"month":3,"day":5}', '{"rulesetId":"moons"}'), [GREGORIAN, moons])?.text).toBe('Y417 · 花月 · 5日 Day 5')
    expect(slotLinkText(slot('DATE', '{"year":417,"month":null,"day":null}'), [GREGORIAN])?.text).toBe('Y417')
  })

  it('falls back to Gregorian when the ruleset is gone, and to the month number before any is loaded', () => {
    const gone = slot('DATE', '{"year":1,"month":2,"day":null}', '{"rulesetId":"gone"}')
    expect(slotLinkText(gone, [GREGORIAN])?.text).toBe(`Y1 · ${GREGORIAN.months[1]!.name}`)
    expect(slotLinkText(gone, [])?.text).toBe('Y1 · 2')
  })

  it('shows the field name for an empty value, a blank text, or a removed or blank choice', () => {
    const empty = { text: '欄位', empty: true }
    expect(slotLinkText(slot('TEXT', null), [])).toEqual(empty)
    expect(slotLinkText(slot('TEXT', '"  "'), [])).toEqual(empty)
    expect(slotLinkText(slot('NUMBER', 'null'), [])).toEqual(empty)
    expect(slotLinkText(slot('DATE', null), [])).toEqual(empty)
    expect(slotLinkText(slot('SELECT', '"gone"', '{"choices":[]}'), [])).toEqual(empty)
    expect(slotLinkText(slot('SELECT', '"c1"', '{"choices":[{"id":"c1","label":""}]}'), [])).toEqual(empty)
  })

  it('covers no other kind', () => {
    for (const kind of ['LONG_TEXT', 'MULTI_SELECT', 'TAGS', 'RELATION', 'LIST', 'TABLE', 'IMAGE', 'DATE_RANGE'] as const) {
      expect(slotLinkText(slot(kind, null), [])).toBeNull()
    }
  })
})
