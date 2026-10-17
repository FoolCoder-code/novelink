import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import EntityShape from './EntityShape.vue'

function render(props: { shape: string; color: string; size?: number; label?: string }) {
  return mount(EntityShape, { props })
}

describe('EntityShape shapes', () => {
  it('renders a circle', () => {
    const wrapper = render({ shape: 'circle', color: 'entity-character' })
    expect(wrapper.findAll('circle')).toHaveLength(1)
    expect(wrapper.find('circle').attributes('r')).toBe('5.5')
  })

  it('renders a diamond as a four-point polygon', () => {
    const wrapper = render({ shape: 'diamond', color: 'entity-location' })
    expect(wrapper.find('polygon').attributes('points')?.split(' ')).toHaveLength(4)
  })

  it('renders a triangle pointing up', () => {
    const wrapper = render({ shape: 'triangle', color: 'entity-item' })
    const points = wrapper.find('polygon').attributes('points')?.split(' ') ?? []
    expect(points).toHaveLength(3)
    expect(points[0].startsWith('6,')).toBe(true)
  })

  it('renders a flat-top hexagon with six points', () => {
    const wrapper = render({ shape: 'hexagon', color: 'entity-faction' })
    expect(wrapper.find('polygon').attributes('points')?.split(' ')).toHaveLength(6)
  })

  it('renders a rounded square with a corner radius of 25 percent of its side', () => {
    const wrapper = render({ shape: 'rounded-square', color: 'entity-event' })
    const rect = wrapper.find('rect')
    expect(rect.attributes('width')).toBe('10')
    expect(Number(rect.attributes('rx'))).toBe(10 * 0.25)
  })

  it('falls back to a circle for an unknown shape', () => {
    const wrapper = render({ shape: 'star', color: 'entity-item' })
    expect(wrapper.findAll('circle')).toHaveLength(1)
    expect(wrapper.find('polygon').exists()).toBe(false)
    expect(wrapper.find('rect').exists()).toBe(false)
  })
})

describe('EntityShape size', () => {
  it('defaults to 12px', () => {
    const style = render({ shape: 'circle', color: 'entity-character' }).attributes('style')
    expect(style).toContain('width: 12px')
    expect(style).toContain('height: 12px')
  })

  it('applies a custom size', () => {
    const style = render({ shape: 'circle', color: 'entity-character', size: 20 }).attributes('style')
    expect(style).toContain('width: 20px')
    expect(style).toContain('height: 20px')
  })
})

describe('EntityShape accessibility', () => {
  it('exposes role img and aria-label when label is set', () => {
    const svg = render({ shape: 'circle', color: 'entity-character', label: '角色' }).attributes()
    expect(svg.role).toBe('img')
    expect(svg['aria-label']).toBe('角色')
    expect(svg['aria-hidden']).toBeUndefined()
  })

  it('is hidden from assistive tech when label is not set', () => {
    const svg = render({ shape: 'circle', color: 'entity-character' }).attributes()
    expect(svg['aria-hidden']).toBe('true')
    expect(svg.role).toBeUndefined()
    expect(svg['aria-label']).toBeUndefined()
  })
})

describe('EntityShape fill', () => {
  it('uses the entity color token as a CSS variable', () => {
    const style = render({ shape: 'diamond', color: 'entity-location' }).attributes('style')
    expect(style).toContain('fill: var(--entity-location)')
  })

  it('falls back to --ink-muted for an unknown color', () => {
    const style = render({ shape: 'diamond', color: 'red' }).attributes('style')
    expect(style).toContain('fill: var(--ink-muted)')
  })

  it('fills a custom hex color directly', () => {
    const style = render({ shape: 'circle', color: '#3a6ea5' }).attributes('style')
    expect(style).toContain('fill: rgb(58, 110, 165)')
  })

  it('adds no outline for a palette token', () => {
    const style = render({ shape: 'circle', color: 'entity-item' }).attributes('style')
    expect(style).not.toContain('stroke')
  })

  it('falls back to --ink-muted for an uppercase hex color', () => {
    const style = render({ shape: 'circle', color: '#3A6EA5' }).attributes('style')
    expect(style).toContain('fill: var(--ink-muted)')
    expect(style).not.toContain('stroke')
  })

  it('contains no hard-coded hex colors', () => {
    const html = render({ shape: 'hexagon', color: 'entity-faction', label: '勢力' }).html()
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })
})

describe('EntityShape contrast outline', () => {
  const SURFACE_VARS = ['--surface-0', '--surface-1', '--surface-2', '--surface-3']
  const LIGHT = ['#f5f5f3', '#fcfcfb', '#ffffff', '#ffffff']
  const DARK = ['#151515', '#1b1b19', '#20201e', '#292826']

  function useSurfaces(surfaces: string[]) {
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      () =>
        ({ getPropertyValue: (name: string) => surfaces[SURFACE_VARS.indexOf(name)] ?? '' }) as unknown as CSSStyleDeclaration,
    )
  }

  afterEach(() => {
    vi.restoreAllMocks()
    delete document.documentElement.dataset.theme
  })

  it('adds no outline for a custom fill that reaches 3:1 on every surface', () => {
    useSurfaces(LIGHT)
    const style = render({ shape: 'circle', color: '#3a6ea5' }).attributes('style')
    expect(style).not.toContain('stroke')
  })

  it('adds an --ink outline for a custom fill that misses 3:1 on a surface', () => {
    useSurfaces(LIGHT)
    const style = render({ shape: 'circle', color: '#d8f5e0' }).attributes('style')
    expect(style).toContain('stroke: var(--ink)')
    expect(style).toContain('stroke-width: 1')
  })

  it('adds the outline only once the dark theme makes the fill fail', async () => {
    useSurfaces(LIGHT)
    const wrapper = render({ shape: 'circle', color: '#3a6ea5' })
    expect(wrapper.attributes('style')).not.toContain('stroke')

    useSurfaces(DARK)
    document.documentElement.dataset.theme = 'dark'
    await new Promise((resolve) => setTimeout(resolve, 0))
    await wrapper.vm.$nextTick()
    expect(wrapper.attributes('style')).toContain('stroke: var(--ink)')
  })
})
