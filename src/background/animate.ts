import type { BgMode } from '@/stores/appearance'

/** Motion runs only when asked for, and never for reduced motion or a hidden page. */
export function shouldAnimate(o: { animate: boolean; mode: BgMode; reducedMotion: boolean; hidden: boolean }): boolean {
  return o.animate && o.mode !== 'none' && o.mode !== 'image' && !o.reducedMotion && !o.hidden
}
