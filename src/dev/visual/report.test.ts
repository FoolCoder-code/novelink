import { describe, expect, it } from 'vitest'
import { renderReport, sortWorstFirst, type CompareRow } from './report.ts'

const rows: CompareRow[] = [
  { name: 'b-low', hash: '/b', design: 'Graph', status: 'compared', score: 2.5, meanAbs: 0.4 },
  { name: 'z-none', hash: '/z', design: null, status: 'no-design' },
  { name: 'a-high', hash: '/a', design: 'Main', status: 'compared', score: 40, meanAbs: 9, sizeMismatch: true },
  { name: 'm-missing', hash: '/m', design: 'Overview', status: 'no-actual' },
]

describe('sortWorstFirst', () => {
  it('puts the highest score first and unscored rows last', () => {
    expect(sortWorstFirst(rows).map((row) => row.name)).toEqual(['a-high', 'b-low', 'm-missing', 'z-none'])
  })
})

describe('renderReport', () => {
  it('lists rows worst first with the unmapped boards', () => {
    const text = renderReport(rows, {
      generatedAt: '2026-10-18T00:00:00Z',
      lang: 'zh+en',
      theme: 'light',
      unmapped: ['SettingsEditor'],
    })
    expect(text.indexOf('a-high')).toBeLessThan(text.indexOf('b-low'))
    expect(text).toContain('40.00% (size differs)')
    expect(text).toContain('not captured')
    expect(text).toContain('Designs with no route: SettingsEditor.')
  })
})
