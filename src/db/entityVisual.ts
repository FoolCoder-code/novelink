export const SHAPES = ['circle', 'diamond', 'triangle', 'hexagon', 'rounded-square'] as const

export type Shape = (typeof SHAPES)[number]

export function isShape(value: unknown): value is Shape {
  return typeof value === 'string' && (SHAPES as readonly string[]).includes(value)
}

export const ENTITY_COLOR_TOKENS = [
  'entity-character',
  'entity-location',
  'entity-item',
  'entity-faction',
  'entity-event',
] as const

export type EntityColorToken = (typeof ENTITY_COLOR_TOKENS)[number]

export function isEntityColorToken(value: unknown): value is EntityColorToken {
  return typeof value === 'string' && (ENTITY_COLOR_TOKENS as readonly string[]).includes(value)
}

export interface EntityVisual {
  shape: Shape
  color: EntityColorToken
}

export const BUILTIN_VISUALS = {
  角色: { shape: 'circle', color: 'entity-character' },
  地點: { shape: 'diamond', color: 'entity-location' },
  物品: { shape: 'triangle', color: 'entity-item' },
  勢力: { shape: 'hexagon', color: 'entity-faction' },
  事件: { shape: 'rounded-square', color: 'entity-event' },
} as const satisfies Record<string, EntityVisual>

const FALLBACK_COLOR_VAR = 'var(--ink-muted)'

// Only whitelisted tokens reach the CSS; anything else gets a neutral fallback.
export function colorVar(token: string): string {
  return isEntityColorToken(token) ? `var(--${token})` : FALLBACK_COLOR_VAR
}
