import { describe, expect, it } from 'vitest'
import { composeLabel } from '@/i18n/language'
import { defaultOptions, type Options } from '@/db/slots'
import { describeOptions } from './describeOptions'

const bilingual = (zh: string, en: string) => composeLabel(zh, en, 'zh-Hant', 'en')
const english = (zh: string, en: string) => composeLabel(zh, en, 'en', 'off')
const names = { t1: '角色', t2: '地點' }

describe('describeOptions', () => {
  it('describes text kinds', () => {
    expect(describeOptions('TEXT', {}, bilingual)).toBe('單行 Single line')
    expect(describeOptions('LONG_TEXT', {}, bilingual)).toBe('多行 Multi-line')
    expect(describeOptions('TAGS', {}, bilingual)).toBe('自由輸入 Free text')
  })

  it('describes date', () => {
    expect(describeOptions('DATE', {}, bilingual)).toBe('日期 Date')
  })

  it('describes number with and without integer and unit', () => {
    const decimal = { integer: false, min: null, max: null, unit: null }
    expect(describeOptions('NUMBER', decimal, bilingual)).toBe('小數 Decimal')
    expect(describeOptions('NUMBER', { ...decimal, integer: true }, bilingual)).toBe('整數 Integer')
    expect(describeOptions('NUMBER', { ...decimal, unit: 'cm' }, bilingual)).toBe('小數 Decimal（cm）')
    expect(describeOptions('NUMBER', { ...decimal, integer: true, unit: 'kg' }, bilingual)).toBe('整數 Integer（kg）')
  })

  it('counts select and multi-select choices', () => {
    const options = { choices: [{ id: 'a', label: '存活' }, { id: 'b', label: '死亡' }] }
    expect(describeOptions('SELECT', options, bilingual)).toBe('2 個選項 2 options')
    expect(describeOptions('MULTI_SELECT', options, bilingual)).toBe('2 個選項 2 options')
    expect(describeOptions('SELECT', { choices: [] }, bilingual)).toBe('0 個選項 0 options')
  })

  it('names the relation target and cardinality', () => {
    expect(describeOptions('RELATION', { targetTypeId: 't1', multiple: false }, bilingual, names)).toBe(
      '→ 角色（單選） (single)',
    )
    expect(describeOptions('RELATION', { targetTypeId: 't2', multiple: true }, bilingual, names)).toBe(
      '→ 地點（多選） (multiple)',
    )
  })

  it('shows a relation with no target type as taking any type', () => {
    expect(describeOptions('RELATION', { targetTypeId: null, multiple: false }, bilingual, names)).toBe(
      '→ 任意類型 Any type（單選） (single)',
    )
  })

  it('shows a placeholder for a relation target missing from the names', () => {
    expect(describeOptions('RELATION', { targetTypeId: 'gone', multiple: false }, bilingual, names)).toBe(
      '→ （未知類型） (unknown type)（單選） (single)',
    )
  })

  it('joins list item field names', () => {
    expect(describeOptions('LIST', defaultOptions('LIST'), bilingual)).toBe('日期 + 文字')
  })

  it('counts table columns', () => {
    const options = {
      columns: [{ id: 'q', name: '數量', kind: 'NUMBER' as const, options: defaultOptions('NUMBER') }],
      defaultView: 'table' as const,
    }
    expect(describeOptions('TABLE', options, bilingual)).toBe('1 欄 1 columns')
    expect(describeOptions('TABLE', { columns: [], defaultView: 'table' }, bilingual)).toBe('0 欄 0 columns')
  })

  it('describes image as single or multiple', () => {
    expect(describeOptions('IMAGE', { multiple: false }, bilingual)).toBe('單張 Single')
    expect(describeOptions('IMAGE', { multiple: true }, bilingual)).toBe('多張 Multiple')
  })

  it('follows the language choice', () => {
    expect(describeOptions('TEXT', {}, english)).toBe('Single line')
    expect(describeOptions('NUMBER', { integer: true, min: null, max: null, unit: null }, english)).toBe('Integer')
    expect(describeOptions('RELATION', { targetTypeId: null, multiple: false }, english)).toBe('→ Any type(single)')
    expect(describeOptions('TABLE', { columns: [], defaultView: 'table' }, english)).toBe('0 columns')
  })

  it('covers every kind with a non-empty description', () => {
    const kinds = ['TEXT', 'LONG_TEXT', 'NUMBER', 'DATE', 'SELECT', 'MULTI_SELECT', 'TAGS', 'RELATION', 'LIST', 'TABLE', 'IMAGE'] as const
    for (const kind of kinds) {
      expect(describeOptions(kind, defaultOptions(kind) as Options, bilingual).length, kind).toBeGreaterThan(0)
    }
  })
})
