import { defineStore } from 'pinia'
import { reactive, watch } from 'vue'

export const BG_MODES = ['none', 'grain', 'contour', 'marble', 'image'] as const
export type BgMode = (typeof BG_MODES)[number]
export type DensityMode = Exclude<BgMode, 'none'>

/** How much of the page shows through glass: clear (the design), mid, or near solid. */
export const GLASS_LEVELS = ['clear', 'mid', 'solid'] as const
export type GlassLevel = (typeof GLASS_LEVELS)[number]

export const IMAGE_BLUR = { min: 0, max: 40 } as const
export const GRAIN_PX = { min: 2, max: 6 } as const

export interface Appearance {
  mode: BgMode
  /** Density 0..100, kept per mode. */
  density: Record<DensityMode, number>
  grainPx: number
  /** Marble light-against-dark spread, 0..100. */
  marbleContrast: number
  /** Picture only: how far it is blurred, in px. */
  imageBlur: number
  /** Contour only: lines glow around the pointer. */
  spotlight: boolean
  animate: boolean
  glassHighlight: boolean
  layeredShadow: boolean
  glassLevel: GlassLevel
  /** Graph: stop the layout simulation early. Saves power, may leave nodes less spread out. */
  graphPerformance: boolean
}

export const DEFAULT_APPEARANCE: Appearance = {
  mode: 'grain',
  density: { grain: 35, contour: 50, marble: 30, image: 40 },
  imageBlur: 4,
  grainPx: 3,
  marbleContrast: 40,
  spotlight: false,
  animate: false,
  glassHighlight: false,
  layeredShadow: false,
  glassLevel: 'clear',
  graphPerformance: false,
}

const KEY = 'novelink.appearance'

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** Reads the saved value; anything missing or invalid falls back to its default. */
export function parseAppearance(raw: string | null): Appearance {
  const d = DEFAULT_APPEARANCE
  let saved: Record<string, unknown> = {}
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (parsed && typeof parsed === 'object') saved = parsed as Record<string, unknown>
  } catch {
    // Unreadable value: use the defaults.
  }
  const density = (saved.density && typeof saved.density === 'object' ? saved.density : {}) as Record<string, unknown>
  return {
    mode: (BG_MODES as readonly unknown[]).includes(saved.mode) ? (saved.mode as BgMode) : d.mode,
    density: {
      grain: clamp(density.grain, 0, 100, d.density.grain),
      contour: clamp(density.contour, 0, 100, d.density.contour),
      marble: clamp(density.marble, 0, 100, d.density.marble),
      image: clamp(density.image, 0, 100, d.density.image),
    },
    grainPx: clamp(saved.grainPx, GRAIN_PX.min, GRAIN_PX.max, d.grainPx),
    imageBlur: clamp(saved.imageBlur, IMAGE_BLUR.min, IMAGE_BLUR.max, d.imageBlur),
    marbleContrast: clamp(saved.marbleContrast, 0, 100, d.marbleContrast),
    spotlight: bool(saved.spotlight, d.spotlight),
    animate: bool(saved.animate, d.animate),
    glassHighlight: bool(saved.glassHighlight, d.glassHighlight),
    layeredShadow: bool(saved.layeredShadow, d.layeredShadow),
    glassLevel: (GLASS_LEVELS as readonly unknown[]).includes(saved.glassLevel) ? (saved.glassLevel as GlassLevel) : d.glassLevel,
    graphPerformance: bool(saved.graphPerformance, d.graphPerformance),
  }
}

/** Page background and glass effects. Global only: settings never inherit. Persisted like the theme. */
export const useAppearanceStore = defineStore('appearance', () => {
  const state = reactive<Appearance>(parseAppearance(localStorage.getItem(KEY)))

  function apply() {
    const root = document.documentElement
    root.dataset.bg = state.mode
    const density = state.mode === 'none' ? 0 : state.density[state.mode]
    root.style.setProperty('--bgv', String(density / 100))
    root.style.setProperty('--bg-blur', `${state.imageBlur}px`)
    root.dataset.glass = state.glassLevel
    root.classList.toggle('fx-spec', state.glassHighlight)
    root.classList.toggle('fx-shadow', state.layeredShadow)
    root.classList.toggle('fx-spot', state.mode === 'contour' && state.spotlight)
    localStorage.setItem(KEY, JSON.stringify(state))
  }
  watch(state, apply, { immediate: true, deep: true })

  return { state }
})
