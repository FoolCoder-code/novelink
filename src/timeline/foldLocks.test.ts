import { beforeEach, expect, it } from 'vitest'
import { readFoldLocks, writeFoldLocks } from './foldLocks'

beforeEach(() => localStorage.clear())

it('keeps the locks of each project apart and reads them back', () => {
  writeFoldLocks('p1', { 'gregorian:l1': 'closed', 'gregorian:block': 'open' })
  expect(readFoldLocks('p1')).toEqual({ 'gregorian:l1': 'closed', 'gregorian:block': 'open' })
  expect(readFoldLocks('p2')).toEqual({})
})

it('drops values that are not a lock, and reads broken data as none', () => {
  localStorage.setItem('novelink.timelineFoldLocks.p1', JSON.stringify({ a: 'closed', b: 'maybe', c: 3 }))
  expect(readFoldLocks('p1')).toEqual({ a: 'closed' })
  localStorage.setItem('novelink.timelineFoldLocks.p1', '{not json')
  expect(readFoldLocks('p1')).toEqual({})
})
