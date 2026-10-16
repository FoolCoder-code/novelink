import { describe, expect, it } from 'vitest'
import { defaultOptions, type Options } from '@/db/slots'
import { describeOptions } from './describeOptions'

const names = { t1: '角色', t2: '地點' }

describe('describeOptions', () => {
  it('describes text kinds', () => {
    expect(describeOptions('TEXT', {})).toBe('單行')
    expect(describeOptions('LONG_TEXT', {})).toBe('多行')
    expect(describeOptions('TAGS', {})).toBe('自由輸入')
  })

  it('describes date', () => {
    expect(describeOptions('DATE', {})).toBe('日期')
  })

  it('describes number with and without integer and unit', () => {
    const decimal = { integer: false, min: null, max: null, unit: null }
    expect(describeOptions('NUMBER', decimal)).toBe('小數')
    expect(describeOptions('NUMBER', { ...decimal, integer: true })).toBe('整數')
    expect(describeOptions('NUMBER', { ...decimal, unit: 'cm' })).toBe('小數（cm）')
    expect(describeOptions('NUMBER', { ...decimal, integer: true, unit: 'kg' })).toBe('整數（kg）')
  })

  it('counts select and multi-select choices', () => {
    const options = { choices: [{ id: 'a', label: '存活' }, { id: 'b', label: '死亡' }] }
    expect(describeOptions('SELECT', options)).toBe('2 個選項')
    expect(describeOptions('MULTI_SELECT', options)).toBe('2 個選項')
    expect(describeOptions('SELECT', { choices: [] })).toBe('0 個選項')
  })

  it('names the relation target and cardinality', () => {
    expect(describeOptions('RELATION', { targetTypeId: 't1', multiple: false }, names)).toBe('→ 角色（單選）')
    expect(describeOptions('RELATION', { targetTypeId: 't2', multiple: true }, names)).toBe('→ 地點（多選）')
  })

  it('shows an unset relation target', () => {
    expect(describeOptions('RELATION', { targetTypeId: null, multiple: false }, names)).toBe('→ （未設定）')
  })

  it('shows a placeholder for a relation target missing from the names', () => {
    expect(describeOptions('RELATION', { targetTypeId: 'gone', multiple: false }, names)).toBe(
      '→ （未知類型）（單選）',
    )
  })

  it('joins list item field names', () => {
    expect(describeOptions('LIST', defaultOptions('LIST'))).toBe('日期 + 文字')
  })

  it('counts table columns', () => {
    const options = {
      columns: [{ id: 'q', name: '數量', kind: 'NUMBER' as const, options: defaultOptions('NUMBER') }],
      defaultView: 'table' as const,
    }
    expect(describeOptions('TABLE', options)).toBe('1 欄')
    expect(describeOptions('TABLE', { columns: [], defaultView: 'table' })).toBe('0 欄')
  })

  it('describes image as single or multiple', () => {
    expect(describeOptions('IMAGE', { multiple: false })).toBe('單張')
    expect(describeOptions('IMAGE', { multiple: true })).toBe('多張')
  })

  it('covers every kind with a non-empty description', () => {
    const kinds = ['TEXT', 'LONG_TEXT', 'NUMBER', 'DATE', 'SELECT', 'MULTI_SELECT', 'TAGS', 'RELATION', 'LIST', 'TABLE', 'IMAGE'] as const
    for (const kind of kinds) {
      expect(describeOptions(kind, defaultOptions(kind) as Options).length, kind).toBeGreaterThan(0)
    }
  })
})
