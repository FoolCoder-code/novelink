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

export type HexColor = `#${string}`

export function isHexColor(value: unknown): value is HexColor {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
}

/// Lowercases a custom hex so it matches the stored form.
export function normalizeHexColor(value: HexColor): HexColor {
  return value.toLowerCase() as HexColor
}

/// A palette token or a custom `#rrggbb` value.
export function isEntityColor(value: unknown): value is EntityColorToken | HexColor {
  return isEntityColorToken(value) || isHexColor(value)
}

const FALLBACK_COLOR_VAR = 'var(--ink-muted)'

// Only whitelisted tokens and validated hex reach the CSS; anything else gets a neutral fallback.
export function colorVar(value: string): string {
  if (isHexColor(value)) return normalizeHexColor(value)
  return isEntityColorToken(value) ? `var(--${value})` : FALLBACK_COLOR_VAR
}

// Entity marks must reach 3:1 against every surface (HANDOFF §7).
export const MARK_MIN_CONTRAST = 3

function channelLuminance(hex: string, offset: number): number {
  const value = parseInt(hex.slice(offset, offset + 2), 16) / 255
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

export function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string) =>
    0.2126 * channelLuminance(hex, 1) + 0.7152 * channelLuminance(hex, 3) + 0.0722 * channelLuminance(hex, 5)
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/// True when a custom fill falls below the mark contrast on any surface.
export function needsContrastOutline(fill: string, surfaces: readonly string[]): boolean {
  if (!isHexColor(fill)) return false
  return surfaces.some((surface) => isHexColor(surface) && contrastRatio(fill, surface) < MARK_MIN_CONTRAST)
}
