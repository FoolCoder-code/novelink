import { describe, expect, it } from 'vitest'
import { legendOrigins, originOf } from './origin'

describe('originOf', () => {
  it('shows overridden for an inherited event the project overrides', () => {
    expect(originOf('overridden', true)).toBe('overridden')
    expect(originOf('overridden', false)).toBe('overridden')
  })

  it('shows inherited for a group event that is not overridden', () => {
    expect(originOf('group', true)).toBe('inherited')
  })

  it('shows project for an own event only in a project with a group attached', () => {
    expect(originOf('own', true)).toBe('project')
  })

  it('shows no origin for own events without a group attached or in a group window', () => {
    expect(originOf('own', false)).toBeNull()
  })
})

describe('legendOrigins', () => {
  it('lists all three origins in priority order when a group is attached to a project', () => {
    expect(legendOrigins(true)).toEqual(['overridden', 'inherited', 'project'])
  })

  it('lists nothing otherwise', () => {
    expect(legendOrigins(false)).toEqual([])
  })
})
