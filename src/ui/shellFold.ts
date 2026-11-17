export type FoldLevel = 'none' | 'inspector' | 'sidebars'

// Folding order is the product's rule: sidebars first. The right-hand inspector goes before the left-hand index.
// shortcut: these two widths are proposals until the author fixes the smallest usable width (ticket 05 Log).
export const FOLD_INSPECTOR_BELOW = 1100
export const FOLD_SIDEBAR_BELOW = 800

/** Which regions are folded for a shell this wide, in CSS pixels. A width of 0 means "not measured yet" and folds nothing. */
export function foldLevel(width: number): FoldLevel {
  if (width <= 0) return 'none'
  if (width < FOLD_SIDEBAR_BELOW) return 'sidebars'
  if (width < FOLD_INSPECTOR_BELOW) return 'inspector'
  return 'none'
}
