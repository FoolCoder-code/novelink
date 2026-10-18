import type { Precision } from '@/api/timeline'

/** Precision choices for a date form. An empty choice means the precision follows the filled fields. */
export const PRECISION_CHOICES: { value: Precision; zh: string; en: string }[] = [
  { value: 'year', zh: '年', en: 'Year' },
  { value: 'month', zh: '月', en: 'Month' },
  { value: 'day', zh: '日', en: 'Day' },
  { value: 'hour', zh: '時', en: 'Hour' },
]
