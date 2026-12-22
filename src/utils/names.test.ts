import { describe, expect, it } from 'vitest'
import { compareNames, nameFinder } from './names'

describe('nameFinder', () => {
  it('finds the query in any of the texts, whatever the case and the spaces around it', () => {
    const find = nameFinder('  ANN ')
    expect([find('Joanna'), find('林默', 'ann'), find('Bob', null, undefined), find()]).toEqual([true, true, false, false])
  })

  it('takes both ways to write an accented letter as the same', () => {
    expect(nameFinder('Cafe\u0301')('CAF\u00c9')).toBe(true)
  })

  it('finds everything with an empty query', () => {
    expect([nameFinder(' ')('x'), nameFinder('')()]).toEqual([true, true])
  })
})

it('compareNames sorts Chinese names the same way in every environment language', () => {
  const names = ['沈舟', '林默', 'Ann', '丁一']
  expect([...names].sort(compareNames)).toEqual([...names].sort((a, b) => a.localeCompare(b, 'zh-Hant')))
})
