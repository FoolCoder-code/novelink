import type { SlotKind } from '@/api/world'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RULESET_ID,
  dateRulesetId,
  defaultOptions,
  defaultValue,
  formatDateRange,
  isEmptyValue,
  newChoiceId,
  parseOptions,
  parseValue,
  SIMPLE_KINDS,
  SLOT_KIND_LABELS,
  summarizeValue,
  serializeOptions,
  slotWidth,
  autoWidth,
  serializeValue,
  USER_SLOT_KINDS,
  validateSlotName,
  type DateRangeValue,
  type Options,
  type Value,
} from './slots'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ALL_KINDS: SlotKind[] = [
  'TEXT', 'LONG_TEXT', 'NUMBER', 'DATE', 'SELECT', 'MULTI_SELECT',
  'TAGS', 'RELATION', 'LIST', 'TABLE', 'IMAGE', 'DATE_RANGE',
]

describe('defaultOptions', () => {
  it.each([
    ['TEXT', {}],
    ['LONG_TEXT', {}],
    ['TAGS', {}],
    ['DATE', { rulesetId: 'gregorian' }],
    ['NUMBER', { integer: false, min: null, max: null, unit: null }],
    ['SELECT', { choices: [] }],
    ['MULTI_SELECT', { choices: [] }],
    ['RELATION', { targetTypeId: null, multiple: false }],
    ['TABLE', { columns: [], defaultView: 'table' }],
    ['IMAGE', { multiple: false }],
    ['LIST', {
      itemFields: [
        { id: 'date', name: '日期', kind: 'DATE', options: { rulesetId: 'gregorian' } },
        { id: 'text', name: '文字', kind: 'TEXT', options: {} },
      ],
    }],
  ])('%s', (kind, expected) => {
    expect(defaultOptions(kind as SlotKind)).toEqual(expected)
  })

  it('returns a fresh object each call', () => {
    const a = defaultOptions('LIST')
    a.itemFields.push({ id: 'x', name: 'x', kind: 'TEXT', options: {} })
    expect(defaultOptions('LIST').itemFields).toHaveLength(2)
  })
})

describe('options round trip', () => {
  const samples: [SlotKind, Options][] = [
    ['NUMBER', { integer: true, min: 0, max: 150, unit: '歲' }],
    ['NUMBER', { integer: false, min: null, max: 1.5, unit: null }],
    ['SELECT', { choices: [{ id: 'a', label: '存活' }, { id: 'b', label: '死亡' }] }],
    ['MULTI_SELECT', { choices: [{ id: 'c1', label: '沉默' }] }],
    ['RELATION', { targetTypeId: 't1', multiple: true }],
    ['RELATION', { targetTypeId: null, multiple: false }],
    ['LIST', {
      itemFields: [
        { id: 'when', name: '時間', kind: 'DATE', options: { rulesetId: 'gregorian' } },
        { id: 'n', name: '數', kind: 'NUMBER', options: { integer: true, min: null, max: null, unit: null } },
        { id: 'st', name: '狀態', kind: 'SELECT', options: { choices: [{ id: 's1', label: '持有' }] } },
        { id: 'rel', name: '關聯', kind: 'RELATION', options: { targetTypeId: 't2', multiple: false } },
      ],
    }],
    ['TABLE', { columns: [], defaultView: 'cards' }],
    ['TABLE', {
      columns: [{ id: 'item', name: '物品', kind: 'RELATION', options: { targetTypeId: 't3', multiple: false } }],
      defaultView: 'list',
    }],
    ['IMAGE', { multiple: true }],
    ['IMAGE', { multiple: false }],
  ]

  it.each(samples)('%s survives serialize then parse', (kind, options) => {
    const json = serializeOptions(kind, options)
    expect(parseOptions(kind, json)).toEqual(options)
  })

  it.each(['TEXT', 'LONG_TEXT', 'TAGS', 'DATE'] as SlotKind[])('serializeOptions returns null for %s', (kind) => {
    expect(serializeOptions(kind, {})).toBeNull()
  })

  it('serializes non-empty kinds to JSON text', () => {
    expect(serializeOptions('IMAGE', { multiple: true })).toBe('{"multiple":true}')
  })
})

describe('parseOptions tolerance', () => {
  it.each(ALL_KINDS)('%s: null, undefined-like and empty input give the default', (kind) => {
    expect(parseOptions(kind, null)).toEqual(defaultOptions(kind))
    expect(parseOptions(kind, '')).toEqual(defaultOptions(kind))
  })

  it.each(ALL_KINDS)('%s: invalid JSON gives the default', (kind) => {
    expect(() => parseOptions(kind, '{not json')).not.toThrow()
    expect(parseOptions(kind, '{not json')).toEqual(defaultOptions(kind))
  })

  it.each(ALL_KINDS)('%s: a JSON non-object gives the default', (kind) => {
    expect(parseOptions(kind, '42')).toEqual(defaultOptions(kind))
    expect(parseOptions(kind, '["a"]')).toEqual(defaultOptions(kind))
    expect(parseOptions(kind, 'null')).toEqual(defaultOptions(kind))
  })

  it('NUMBER: wrong types fall back per field', () => {
    expect(parseOptions('NUMBER', '{"integer":"yes","min":"1","max":null,"unit":42}')).toEqual({
      integer: false, min: null, max: null, unit: null,
    })
  })

  it('NUMBER: non-finite bounds become null and unit is trimmed', () => {
    expect(parseOptions('NUMBER', '{"min":1e999,"max":3,"unit":"  歲 "}')).toEqual({
      integer: false, min: null, max: 3, unit: '歲',
    })
    expect(parseOptions('NUMBER', '{"unit":"   "}').unit).toBeNull()
  })

  it('SELECT: drops invalid, empty-id and duplicate choices', () => {
    const json = JSON.stringify({
      choices: [{ id: 'a', label: 'A' }, { id: '', label: 'x' }, 'bad', { id: 'a', label: 'dup' }, { id: 'b' }],
    })
    expect(parseOptions('SELECT', json)).toEqual({
      choices: [{ id: 'a', label: 'A' }, { id: 'b', label: '' }],
    })
  })

  it('SELECT: non-array choices give an empty list', () => {
    expect(parseOptions('MULTI_SELECT', '{"choices":"x"}')).toEqual({ choices: [] })
  })

  it('RELATION: wrong types fall back', () => {
    expect(parseOptions('RELATION', '{"targetTypeId":7,"multiple":"true"}')).toEqual({
      targetTypeId: null, multiple: false,
    })
  })

  it('TABLE: unknown view falls back to table', () => {
    expect(parseOptions('TABLE', '{"defaultView":"grid"}')).toEqual({ columns: [], defaultView: 'table' })
  })

  it('LIST: sub-fields with unknown kind or bad id are dropped', () => {
    const json = JSON.stringify({
      itemFields: [
        { id: 'ok', name: '好', kind: 'TEXT' },
        { id: 'bad', name: '壞', kind: 'TABLE' },
        { id: '', name: '空', kind: 'TEXT' },
        { id: 'ok', name: '重複', kind: 'NUMBER' },
        'junk',
      ],
    })
    expect(parseOptions('LIST', json)).toEqual({
      itemFields: [{ id: 'ok', name: '好', kind: 'TEXT', options: {} }],
    })
  })

  it('LIST: a non-array itemFields gives the default fields', () => {
    expect(parseOptions('LIST', '{"itemFields":5}')).toEqual(defaultOptions('LIST'))
  })

  it('TABLE: sub-field options are cleaned with their own kind', () => {
    const json = JSON.stringify({
      columns: [{ id: 'n', name: '數', kind: 'NUMBER', options: { integer: 1, unit: '張' } }],
    })
    expect(parseOptions('TABLE', json)).toEqual({
      columns: [{ id: 'n', name: '數', kind: 'NUMBER', options: { integer: false, min: null, max: null, unit: '張' } }],
      defaultView: 'table',
    })
  })
})

const numberOpts = { integer: false, min: null, max: null, unit: null }
const intOpts = { integer: true, min: null, max: null, unit: null }
const selectOpts = { choices: [{ id: 'a', label: '存活' }, { id: 'b', label: '死亡' }] }
const singleRel = { targetTypeId: 't1', multiple: false }
const multiRel = { targetTypeId: 't1', multiple: true }
const listOpts = defaultOptions('LIST')

describe('value round trip', () => {
  const samples: [SlotKind, Options, Value][] = [
    ['TEXT', {}, '林默'],
    ['LONG_TEXT', {}, '第一行\n第二行'],
    ['NUMBER', numberOpts, 27.5],
    ['NUMBER', numberOpts, null],
    ['NUMBER', intOpts, 3],
    ['DATE', {}, { year: 412, month: 3, day: 9 }],
    ['DATE', {}, { year: -5, month: null, day: null }],
    ['DATE', {}, { year: 412, month: 3, day: null }],
    ['DATE', {}, null],
    ['SELECT', selectOpts, 'a'],
    ['SELECT', selectOpts, null],
    ['MULTI_SELECT', selectOpts, ['b', 'a']],
    ['MULTI_SELECT', selectOpts, []],
    ['TAGS', {}, ['主角', '信差']],
    ['RELATION', singleRel, 'e1'],
    ['RELATION', singleRel, null],
    ['RELATION', multiRel, ['e1', 'e2']],
    ['RELATION', multiRel, []],
    ['LIST', listOpts, [{ date: { year: 412, month: 1, day: null }, text: '離開' }]],
    ['LIST', listOpts, []],
    ['TABLE', { columns: [{ id: 'q', name: '數', kind: 'NUMBER', options: intOpts }], defaultView: 'table' }, [{ q: 2 }, { q: null }]],
    ['IMAGE', { multiple: false }, 'assets/a.png'],
    ['IMAGE', { multiple: false }, null],
    ['IMAGE', { multiple: true }, ['assets/a.png', 'assets/b.png']],
    ['IMAGE', { multiple: true }, []],
  ]

  it.each(samples)('%s survives serialize then parse', (kind, options, value) => {
    const json = serializeValue(kind, options, value)
    expect(parseValue(kind, options, json)).toEqual(value)
  })

  it('serializeValue always returns JSON text', () => {
    expect(JSON.parse(serializeValue('NUMBER', numberOpts, Number.NaN))).toBeNull()
    expect(serializeValue('TEXT', {}, '')).toBe('""')
  })
})

describe('defaultValue', () => {
  it.each([
    ['TEXT', {}, ''],
    ['LONG_TEXT', {}, ''],
    ['NUMBER', numberOpts, null],
    ['DATE', {}, null],
    ['SELECT', selectOpts, null],
    ['MULTI_SELECT', selectOpts, []],
    ['TAGS', {}, []],
    ['RELATION', singleRel, null],
    ['RELATION', multiRel, []],
    ['LIST', listOpts, []],
    ['TABLE', { columns: [], defaultView: 'table' }, []],
    ['IMAGE', { multiple: false }, null],
    ['IMAGE', { multiple: true }, []],
  ] as [SlotKind, Options, Value][])('%s', (kind, options, expected) => {
    expect(defaultValue(kind, options)).toEqual(expected)
  })
})

describe('parseValue tolerance', () => {
  it.each(['TEXT', 'LONG_TEXT', 'NUMBER', 'DATE', 'SELECT', 'MULTI_SELECT', 'TAGS', 'RELATION', 'LIST', 'TABLE', 'IMAGE'] as SlotKind[])(
    '%s: null, undefined and invalid JSON give the default',
    (kind) => {
      const options = defaultOptions(kind)
      const expected = defaultValue(kind, options)
      expect(parseValue(kind, options, null)).toEqual(expected)
      expect(parseValue(kind, options, undefined)).toEqual(expected)
      expect(parseValue(kind, options, '{oops')).toEqual(expected)
    },
  )

  it('TEXT and LONG_TEXT reject non-strings', () => {
    expect(parseValue('TEXT', {}, '42')).toBe('')
    expect(parseValue('LONG_TEXT', {}, '["a"]')).toBe('')
  })

  it('NUMBER rejects non-numbers', () => {
    expect(parseValue('NUMBER', numberOpts, '"27"')).toBeNull()
    expect(parseValue('NUMBER', numberOpts, '{"n":1}')).toBeNull()
  })

  it('NUMBER does not clamp to min and max', () => {
    expect(parseValue('NUMBER', { ...numberOpts, min: 0, max: 10 }, '999')).toBe(999)
  })

  it('NUMBER with integer truncates toward zero', () => {
    expect(parseValue('NUMBER', intOpts, '3.9')).toBe(3)
    expect(parseValue('NUMBER', intOpts, '-3.9')).toBe(-3)
    expect(Object.is(parseValue('NUMBER', intOpts, '-0.4'), 0)).toBe(true)
  })

  it('NUMBER without integer keeps fractions', () => {
    expect(parseValue('NUMBER', numberOpts, '3.9')).toBe(3.9)
  })

  it('NUMBER turns NaN and non-finite values into null', () => {
    expect(serializeValue('NUMBER', numberOpts, Number.NaN)).toBe('null')
    expect(serializeValue('NUMBER', numberOpts, Number.POSITIVE_INFINITY)).toBe('null')
    expect(parseValue('NUMBER', numberOpts, '1e999')).toBeNull()
    expect(parseValue('NUMBER', intOpts, '1e999')).toBeNull()
  })

  it.each([
    ['{"year":412,"month":3,"day":9}', { year: 412, month: 3, day: 9 }],
    ['{"year":412,"month":13,"day":1}', { year: 412, month: 13, day: 1 }],
    ['{"year":412,"month":0,"day":1}', { year: 412, month: null, day: null }],
    ['{"year":412,"month":0,"day":1}', { year: 412, month: null, day: null }],
    ['{"year":412,"month":3,"day":32}', { year: 412, month: 3, day: 32 }],
    ['{"year":412,"month":3,"day":0}', { year: 412, month: 3, day: null }],
    ['{"year":412,"month":3.5,"day":2}', { year: 412, month: null, day: null }],
    ['{"year":412,"day":5}', { year: 412, month: null, day: null }],
    ['{"year":412.5,"month":3,"day":2}', null],
    ['{"year":"412","month":3,"day":2}', null],
    ['{"month":3,"day":2}', null],
    ['{"year":412,"month":null,"day":9}', { year: 412, month: null, day: null }],
    ['{"year":-1,"month":12,"day":31}', { year: -1, month: 12, day: 31 }],
    ['"2026-10-16"', null],
    ['[2026]', null],
  ])('DATE %s', (json, expected) => {
    expect(parseValue('DATE', {}, json)).toEqual(expected)
  })

  it('SELECT keeps only ids that exist in choices', () => {
    expect(parseValue('SELECT', selectOpts, '"a"')).toBe('a')
    expect(parseValue('SELECT', selectOpts, '"zzz"')).toBeNull()
    expect(parseValue('SELECT', selectOpts, '["a"]')).toBeNull()
  })

  it('MULTI_SELECT drops unknown ids and dedupes, keeping order', () => {
    expect(parseValue('MULTI_SELECT', selectOpts, '["b","x","a","b"]')).toEqual(['b', 'a'])
    expect(parseValue('MULTI_SELECT', selectOpts, '"a"')).toEqual([])
  })

  it('SELECT stable ids: renaming a label keeps the stored value valid', () => {
    const stored = serializeValue('SELECT', selectOpts, 'a')
    const renamed = { choices: [{ id: 'a', label: '倖存' }, { id: 'b', label: '死亡' }] }
    expect(parseValue('SELECT', renamed, stored)).toBe('a')
  })

  it('TAGS trims, drops empty and dedupes', () => {
    expect(parseValue('TAGS', {}, '["  主角 ","", "   ", "主角", "信差"]')).toEqual(['主角', '信差'])
    expect(parseValue('TAGS', {}, '"主角"')).toEqual([])
    expect(parseValue('TAGS', {}, '[1, null, "x"]')).toEqual(['x'])
  })

  it('RELATION stored array read as single takes the first id', () => {
    expect(parseValue('RELATION', singleRel, '["e1","e2"]')).toBe('e1')
    expect(parseValue('RELATION', singleRel, '[]')).toBeNull()
  })

  it('RELATION stored string read as multiple becomes a one-element array', () => {
    expect(parseValue('RELATION', multiRel, '"e1"')).toEqual(['e1'])
  })

  it('RELATION drops empty and duplicate ids and wrong types', () => {
    expect(parseValue('RELATION', singleRel, '""')).toBeNull()
    expect(parseValue('RELATION', singleRel, '7')).toBeNull()
    expect(parseValue('RELATION', multiRel, '["e1","","e1",3]')).toEqual(['e1'])
  })

  it('IMAGE stored array read as single takes the first path', () => {
    expect(parseValue('IMAGE', { multiple: false }, '["a.png","b.png"]')).toBe('a.png')
  })

  it('IMAGE stored string read as multiple becomes a one-element array', () => {
    expect(parseValue('IMAGE', { multiple: true }, '"a.png"')).toEqual(['a.png'])
  })

  it('LIST keeps only known keys and fills missing cells with defaults', () => {
    const json = JSON.stringify([{ date: { year: 412, month: 2, day: 1 }, text: '好', extra: 'drop' }, { text: 7 }, 'junk'])
    expect(parseValue('LIST', listOpts, json)).toEqual([
      { date: { year: 412, month: 2, day: 1 }, text: '好' },
      { date: null, text: '' },
    ])
  })

  it('LIST cells use the sub-field kind and options', () => {
    const opts = {
      itemFields: [{ id: 'n', name: '數', kind: 'NUMBER', options: intOpts }],
    } as Options
    expect(parseValue('LIST', opts, '[{"n":2.8}]')).toEqual([{ n: 2 }])
  })

  it('LIST with a non-array gives an empty list', () => {
    expect(parseValue('LIST', listOpts, '{"date":1}')).toEqual([])
  })

  it('TABLE keeps only known column keys', () => {
    const opts = {
      columns: [{ id: 'item', name: '物品', kind: 'SELECT', options: selectOpts }],
      defaultView: 'table',
    } as Options
    expect(parseValue('TABLE', opts, '[{"item":"b","junk":1},{"item":"zzz"}]')).toEqual([
      { item: 'b' },
      { item: null },
    ])
  })
})

describe('isEmptyValue', () => {
  it.each([
    ['TEXT', '', true],
    ['TEXT', '   \n ', true],
    ['TEXT', 'x', false],
    ['NUMBER', null, true],
    ['NUMBER', 0, false],
    ['DATE', null, true],
    ['DATE', { year: 1, month: null, day: null }, false],
    ['SELECT', null, true],
    ['MULTI_SELECT', [], true],
    ['MULTI_SELECT', ['a'], false],
    ['TAGS', [], true],
    ['RELATION', null, true],
    ['RELATION', [], true],
    ['LIST', [], true],
    ['TABLE', [{}], false],
    ['IMAGE', null, true],
    ['IMAGE', ['a.png'], false],
  ] as [SlotKind, Value, boolean][])('%s %j -> %s', (kind, value, expected) => {
    expect(isEmptyValue(kind, value)).toBe(expected)
  })
})

describe('summarizeValue', () => {
  const ctx = { entryNames: { e1: '林默', e2: '沈舟' } }
  const sel = selectOpts
  const cases: [SlotKind, Options, Value, string][] = [
    ['TEXT', {}, '  林默\n第二行', '林默'],
    ['TEXT', {}, '\n\n  第一個非空  \n', '第一個非空'],
    ['TEXT', {}, '   ', ''],
    ['LONG_TEXT', {}, '', ''],
    ['NUMBER', { ...numberOpts, unit: '歲' }, 27, '27 歲'],
    ['NUMBER', numberOpts, 27, '27'],
    ['NUMBER', numberOpts, 0, '0'],
    ['NUMBER', numberOpts, null, ''],
    ['DATE', {}, { year: 412, month: 3, day: 9 }, 'Y412-3-9'],
    ['DATE', {}, { year: 412, month: 3, day: null }, 'Y412-3'],
    ['DATE', {}, { year: 412, month: null, day: null }, 'Y412'],
    ['DATE', {}, null, ''],
    ['SELECT', sel, 'a', '存活'],
    ['SELECT', sel, 'zzz', ''],
    ['SELECT', sel, null, ''],
    ['MULTI_SELECT', sel, ['b', 'zzz', 'a'], '死亡、存活'],
    ['MULTI_SELECT', sel, [], ''],
    ['TAGS', {}, ['主角', '信差'], '#主角 #信差'],
    ['TAGS', {}, [], ''],
    ['RELATION', singleRel, 'e1', '林默'],
    ['RELATION', singleRel, 'zzz', '?'],
    ['RELATION', singleRel, null, ''],
    ['RELATION', multiRel, ['e1', 'e2'], '林默、沈舟'],
    ['LIST', listOpts, [{ date: null, text: 'a' }, { date: null, text: 'b' }], '2 項 2 items'],
    ['LIST', listOpts, [], ''],
    ['TABLE', { columns: [], defaultView: 'table' }, [{}, {}, {}], '3 列 3 rows'],
    ['TABLE', { columns: [], defaultView: 'table' }, [], ''],
    ['IMAGE', { multiple: false }, 'assets/a.png', '圖片 Image'],
    ['IMAGE', { multiple: true }, ['a.png', 'b.png'], '2 張 2 images'],
    ['IMAGE', { multiple: true }, [], ''],
  ]

  it.each(cases)('%s %j -> %j', (kind, options, value, expected) => {
    expect(summarizeValue(kind, options, value, ctx)).toBe(expected)
  })

  it('RELATION without any entry names falls back to ?', () => {
    expect(summarizeValue('RELATION', singleRel, 'e1', {})).toBe('?')
  })
})

describe('validateSlotName', () => {
  it('asks for a name when empty after trim', () => {
    expect(validateSlotName('', [])).toBe('請輸入欄位名稱 Enter a field name')
    expect(validateSlotName('   ', ['年齡'])).toBe('請輸入欄位名稱 Enter a field name')
  })

  it('rejects a duplicate of another slot name', () => {
    expect(validateSlotName('年齡', ['全名', '年齡'])).toBe('欄位名稱重複 Field name already in use')
    expect(validateSlotName(' 年齡 ', ['年齡'])).toBe('欄位名稱重複 Field name already in use')
  })

  it('is case-sensitive', () => {
    expect(validateSlotName('age', ['Age'])).toBeNull()
  })

  it('accepts a unique name', () => {
    expect(validateSlotName('所屬勢力', ['全名', '年齡'])).toBeNull()
  })
})

describe('labels', () => {
  it('has a label for every slot kind', () => {
    expect(SLOT_KIND_LABELS).toEqual({
      TEXT: 'TEXT',
      LONG_TEXT: 'LONG TEXT',
      NUMBER: 'NUMBER',
      DATE: 'DATE',
      SELECT: 'SELECT',
      MULTI_SELECT: 'MULTI-SELECT',
      TAGS: 'TAGS',
      RELATION: 'RELATION',
      LIST: 'LIST',
      TABLE: 'TABLE',
      IMAGE: 'IMAGE',
      DATE_RANGE: 'DATE RANGE',
    })
  })

  it('lists the simple kinds used by LIST items and TABLE columns', () => {
    expect(SIMPLE_KINDS).toEqual(['TEXT', 'NUMBER', 'DATE', 'SELECT', 'RELATION'])
  })
})

describe('newChoiceId', () => {
  it('returns distinct non-empty ids', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newChoiceId()))
    expect(ids.size).toBe(50)
    expect([...ids].every((id) => id.length > 0)).toBe(true)
  })
})

describe('DATE ruleset option', () => {
  it('defaults to the built-in Gregorian ruleset', () => {
    expect(defaultOptions('DATE')).toEqual({ rulesetId: DEFAULT_RULESET_ID })
    expect(parseOptions('DATE', null)).toEqual({ rulesetId: 'gregorian' })
  })

  it('keeps an explicit ruleset id through serialize and parse', () => {
    const json = serializeOptions('DATE', { rulesetId: 'fantasy' })
    expect(json).toBe('{"rulesetId":"fantasy"}')
    expect(parseOptions('DATE', json)).toEqual({ rulesetId: 'fantasy' })
  })

  it('stores the default ruleset as null so existing DATE slots stay unchanged', () => {
    expect(serializeOptions('DATE', { rulesetId: 'gregorian' })).toBeNull()
  })

  it.each(['{"rulesetId":""}', '{"rulesetId":"  "}', '{"rulesetId":3}', '{"other":1}', '[]', 'not json'])(
    'falls back to Gregorian for %s',
    (json) => {
      expect(parseOptions('DATE', json)).toEqual({ rulesetId: 'gregorian' })
    },
  )

  it('reads the id from raw options and falls back for anything else', () => {
    expect(dateRulesetId({ rulesetId: 'fantasy' })).toBe('fantasy')
    expect(dateRulesetId({})).toBe('gregorian')
    expect(dateRulesetId(null)).toBe('gregorian')
  })
})

describe('DATE_RANGE values', () => {
  const range = {
    start: { year: 417, month: 3, day: 2, hour: null },
    end: { year: 418, month: null, day: null, hour: null },
    precision: 'day' as const,
  }

  it('keeps a well-formed range and drops malformed parts', () => {
    expect(parseValue('DATE_RANGE', {}, JSON.stringify(range))).toEqual(range)
    expect(parseValue('DATE_RANGE', {}, '"oops"')).toEqual({ start: null, end: null, precision: null })
    expect((parseValue('DATE_RANGE', {}, JSON.stringify({ ...range, precision: 'week' })) as DateRangeValue).precision).toBeNull()
  })

  it('shows start and end to the precision, and only the start when there is no end', () => {
    expect(formatDateRange(range)).toBe('Y417-03-02 – Y418')
    expect(formatDateRange({ ...range, end: null })).toBe('Y417-03-02')
    expect(formatDateRange({ start: null, end: null, precision: null })).toBe('')
    expect(summarizeValue('DATE_RANGE', {}, range, {})).toBe('Y417-03-02 – Y418')
  })

  it('has a label and a default value, and the designer does not offer it', () => {
    expect(SLOT_KIND_LABELS.DATE_RANGE).toBe('DATE RANGE')
    expect(defaultValue('DATE_RANGE', {})).toEqual({ start: null, end: null, precision: null })
    expect(USER_SLOT_KINDS).not.toContain('DATE_RANGE')
  })

  it('matches the kinds the Rust SlotKind writes to the database', () => {
    const rust = readFileSync(join(process.cwd(), 'src-tauri/src/db/types.rs'), 'utf8')
    const body = rust.slice(rust.indexOf('pub fn as_str'), rust.indexOf('pub fn parse'))
    const names = [...body.matchAll(/=> "([A-Z_]+)"/g)].map((m) => m[1]).sort()
    expect(names).toEqual(Object.keys(SLOT_KIND_LABELS).sort())
  })
})

describe('slot width', () => {
  it('stores the width next to the kind options and reads it back', () => {
    expect(serializeOptions('TEXT', {}, 3)).toBe('{"width":3}')
    expect(serializeOptions('IMAGE', { multiple: true }, 8)).toBe('{"multiple":true,"width":8}')
    expect(slotWidth('{"multiple":true,"width":8}')).toBe(8)
  })

  it('keeps automatic as no stored value and rejects bad widths', () => {
    expect(serializeOptions('TEXT', {}, null)).toBeNull()
    expect(serializeOptions('TEXT', {}, 9)).toBeNull()
    expect(serializeOptions('TEXT', {}, 0)).toBeNull()
    expect(slotWidth(null)).toBeNull()
    expect(slotWidth('{"width":2.5}')).toBeNull()
    expect(slotWidth('not json')).toBeNull()
  })

  it('leaves width out of the kind options', () => {
    expect(parseOptions('IMAGE', '{"multiple":true,"width":8}')).toEqual({ multiple: true })
  })

  it('picks the automatic width by kind', () => {
    expect(autoWidth('NUMBER')).toBe(2)
    expect(autoWidth('TEXT')).toBe(4)
    expect(autoWidth('LONG_TEXT')).toBe(8)
    expect(autoWidth('TABLE')).toBe(8)
  })
})
