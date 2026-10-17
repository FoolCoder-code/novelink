import type { RulesetOrigin, Violation } from '@/api/calendar'

type Translate = (zh: string, en: string) => string

const violations: Record<string, [string, string]> = {
  'month.out_of_range': ['月份超出範圍', 'Month is out of range'],
  'day.out_of_range': ['日超出範圍', 'Day is out of range'],
  'day.needs_month': ['填日前需先填月', 'Day needs a month first'],
  'hour.out_of_range': ['時超出範圍', 'Hour is out of range'],
  'minute.out_of_range': ['分超出範圍', 'Minute is out of range'],
  'minute.needs_hour': ['填分前需先填時', 'Minute needs an hour first'],
}

export function violationText(violation: Violation, translate: Translate): string {
  const pair = violations[`${violation.part}.${violation.code}`]
  return pair ? translate(pair[0], pair[1]) : translate('日期不符合曆法', 'Date does not fit the calendar')
}

export function originText(origin: RulesetOrigin, translate: Translate): string {
  if (origin === 'builtin') return translate('內建', 'Built-in')
  if (origin === 'group') return translate('群組', 'Group')
  return translate('專案', 'Project')
}
