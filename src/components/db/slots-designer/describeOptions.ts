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

export function describeOptions(kind: SlotKind, options: Options, typeNames: Record<string, string> = {}): string {
  switch (kind) {
    case 'TEXT':
      return '單行'
    case 'LONG_TEXT':
      return '多行'
    case 'DATE':
      return '日期'
    case 'NUMBER': {
      const { integer, unit } = options as NumberOptions
      const base = integer ? '整數' : '小數'
      return unit ? `${base}（${unit}）` : base
    }
    case 'SELECT':
    case 'MULTI_SELECT':
      return `${(options as SelectOptions).choices.length} 個選項`
    case 'TAGS':
      return '自由輸入'
    case 'RELATION': {
      const { targetTypeId, multiple } = options as RelationOptions
      const suffix = multiple ? '（多選）' : '（單選）'
      if (targetTypeId === null) return '→ （未設定）'
      return `→ ${typeNames[targetTypeId] ?? '（未知類型）'}${suffix}`
    }
    case 'LIST':
      return (options as ListOptions).itemFields.map((field) => field.name).join(' + ')
    case 'TABLE':
      return `${(options as TableOptions).columns.length} 欄`
    case 'IMAGE':
      return (options as ImageOptions).multiple ? '多張' : '單張'
    default:
      return ''
  }
}
