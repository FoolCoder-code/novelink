import { describe, expect, it } from 'vitest'
import { originText, violationText } from './text'

const translate = (zh: string, en: string) => `${zh} ${en}`

describe('violationText', () => {
  it('maps each part and code to bilingual text', () => {
    expect(violationText({ part: 'month', code: 'out_of_range' }, translate)).toBe('月份超出範圍 Month is out of range')
    expect(violationText({ part: 'day', code: 'needs_month' }, translate)).toBe('填日前需先填月 Day needs a month first')
    expect(violationText({ part: 'minute', code: 'needs_hour' }, translate)).toBe('填分前需先填時 Minute needs an hour first')
  })

  it('falls back to a generic message for an unknown pair', () => {
    expect(violationText({ part: 'hour', code: 'needs_month' } as never, translate)).toBe(
      '日期不符合曆法 Date does not fit the calendar',
    )
  })
})

describe('originText', () => {
  it('names each origin', () => {
    expect(originText('builtin', translate)).toBe('內建 Built-in')
    expect(originText('group', translate)).toBe('群組 Group')
    expect(originText('project', translate)).toBe('專案 Project')
  })
})
