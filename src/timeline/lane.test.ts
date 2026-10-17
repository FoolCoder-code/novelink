import { describe, expect, it } from 'vitest'
import { laneMark } from './lane'

describe('laneMark', () => {
  it('gives every own lane the same neutral dot', () => {
    expect(laneMark('own')).toEqual({ shape: 'dot', token: 'var(--ink-muted)' })
    expect(laneMark('own')).toEqual(laneMark('own'))
  })

  it('marks group lanes as read-only folders', () => {
    expect(laneMark('group')).toEqual({ shape: 'folder', token: 'var(--ink-muted)' })
  })
})
