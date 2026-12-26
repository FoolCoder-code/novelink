import type { SlotKind } from '@/api/world'
import type {
  ImageOptions,
  ListOptions,
  NumberOptions,
  Options,
  RelationOptions,
  SelectOptions,
  TableOptions,
} from '@/db/slots'

export type Label = (zh: string, en: string) => string

export function describeOptions(
  kind: SlotKind,
  options: Options,
  label: Label,
  typeNames: Record<string, string> = {},
): string {
  switch (kind) {
    case 'TEXT':
      return label('單行', 'Single line')
    case 'LONG_TEXT':
      return label('多行', 'Multi-line')
    case 'DATE':
      return label('日期', 'Date')
    case 'NUMBER': {
      const { integer, unit } = options as NumberOptions
      const base = integer ? label('整數', 'Integer') : label('小數', 'Decimal')
      return unit ? `${base}（${unit}）` : base
    }
    case 'SELECT':
    case 'MULTI_SELECT': {
      const count = (options as SelectOptions).choices.length
      return label(`${count} 個選項`, `${count} options`)
    }
    case 'TAGS':
      return label('自由輸入', 'Free text')
    case 'RELATION': {
      const { targetTypeId, multiple } = options as RelationOptions
      const cardinality = multiple ? label('（多選）', '(multiple)') : label('（單選）', '(single)')
      // No target type takes an entry of any type.
      const target = targetTypeId === null ? label('任意類型', 'Any type') : (typeNames[targetTypeId] ?? label('（未知類型）', '(unknown type)'))
      return `→ ${target}${cardinality}`
    }
    case 'LIST':
      return (options as ListOptions).itemFields.map((field) => field.name).join(' + ')
    case 'TABLE': {
      const count = (options as TableOptions).columns.length
      return label(`${count} 欄`, `${count} columns`)
    }
    case 'IMAGE':
      return (options as ImageOptions).multiple ? label('多張', 'Multiple') : label('單張', 'Single')
    default:
      return ''
  }
}
