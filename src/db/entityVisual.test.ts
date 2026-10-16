import { describe, expect, it } from 'vitest'
import {
  BUILTIN_VISUALS,
  colorVar,
  ENTITY_COLOR_TOKENS,
  isEntityColorToken,
  isShape,
  SHAPES,
} from './entityVisual'

describe('isShape', () => {
  it.each(SHAPES)('accepts %s', (shape) => {
    expect(isShape(shape)).toBe(true)
  })

  it.each(['square', 'Circle', '', 'hexagon ', undefined, null, 1])('rejects %s', (value) => {
    expect(isShape(value)).toBe(false)
  })
})

describe('isEntityColorToken', () => {
  it.each(ENTITY_COLOR_TOKENS)('accepts %s', (token) => {
    expect(isEntityColorToken(token)).toBe(true)
  })

  it.each(['ink', 'entity-unknown', 'accent', '', undefined, 0])('rejects %s', (value) => {
    expect(isEntityColorToken(value)).toBe(false)
  })
})

describe('colorVar', () => {
  it('maps a known token to its CSS variable', () => {
    expect(colorVar('entity-location')).toBe('var(--entity-location)')
  })

  it.each([
    'ink',
    'red); background: url(evil',
    'entity-unknown',
    '',
  ])('falls back to --ink-muted for %j', (value) => {
    expect(colorVar(value)).toBe('var(--ink-muted)')
  })
})

describe('BUILTIN_VISUALS', () => {
  it('covers the five built-in types by Chinese name', () => {
    expect(Object.keys(BUILTIN_VISUALS)).toEqual(['角色', '地點', '物品', '勢力', '事件'])
  })

  it('maps each built-in type to its shape and color', () => {
    expect(BUILTIN_VISUALS['角色']).toEqual({ shape: 'circle', color: 'entity-character' })
    expect(BUILTIN_VISUALS['地點']).toEqual({ shape: 'diamond', color: 'entity-location' })
    expect(BUILTIN_VISUALS['物品']).toEqual({ shape: 'triangle', color: 'entity-item' })
    expect(BUILTIN_VISUALS['勢力']).toEqual({ shape: 'hexagon', color: 'entity-faction' })
    expect(BUILTIN_VISUALS['事件']).toEqual({ shape: 'rounded-square', color: 'entity-event' })
  })

  it('uses only valid shapes and color tokens', () => {
    for (const visual of Object.values(BUILTIN_VISUALS)) {
      expect(isShape(visual.shape)).toBe(true)
      expect(isEntityColorToken(visual.color)).toBe(true)
    }
  })
})
