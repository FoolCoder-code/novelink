import { expect, it } from 'vitest'
import { shouldAnimate } from './animate'

const on = { animate: true, mode: 'contour', reducedMotion: false, hidden: false } as const

it('runs only when asked for', () => {
  expect(shouldAnimate(on)).toBe(true)
  expect(shouldAnimate({ ...on, animate: false })).toBe(false)
})

it('stops for no background, reduced motion and a hidden page', () => {
  expect(shouldAnimate({ ...on, mode: 'none' })).toBe(false)
  expect(shouldAnimate({ ...on, reducedMotion: true })).toBe(false)
  expect(shouldAnimate({ ...on, hidden: true })).toBe(false)
})
