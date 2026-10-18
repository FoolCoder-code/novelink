import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it } from 'vitest'
import OriginBadge from './OriginBadge.vue'

const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')

function block(selector: RegExp): Record<string, string> {
  const body = tokens.match(selector)?.[1] ?? ''
  const vars: Record<string, string> = {}
  for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) vars[name] = value
  return vars
}

const light = block(/:root, \[data-theme="light"\] \{([^}]*)\}/)
const dark = block(/\[data-theme="dark"\] \{([^}]*)\}/)

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

beforeEach(() => {
  setActivePinia(createPinia())
})

const mountBadge = (props: InstanceType<typeof OriginBadge>['$props']) => mount(OriginBadge, { props })

describe('OriginBadge', () => {
  it('shows 群組 with a down arrow for the group origin', () => {
    const wrapper = mountBadge({ origin: 'group' })
    expect(wrapper.classes()).toContain('ob--group')
    expect(wrapper.find('.ob__text').text()).toBe('群組 Group')
    expect(wrapper.find('.ob__arrow').attributes('aria-hidden')).toBe('true')
  })

  it('shows 專案 without an arrow for the project origin', () => {
    const wrapper = mountBadge({ origin: 'project' })
    expect(wrapper.classes()).toContain('ob--project')
    expect(wrapper.find('.ob__text').text()).toBe('專案 Project')
    expect(wrapper.find('.ob__arrow').exists()).toBe(false)
  })

  it('replaces the text with a given name and keeps the origin in the accessible text', () => {
    const wrapper = mountBadge({ origin: 'group', text: '灰港群組' })
    expect(wrapper.find('.ob__text').text()).toBe('灰港群組')
    expect(wrapper.find('.ob__sr').text()).toBe('群組 Group:')
    expect(wrapper.element.textContent).toContain('群組 Group: 灰港群組')
  })

  it('does not add the accessible origin prefix when showing the default text', () => {
    expect(mountBadge({ origin: 'project' }).find('.ob__sr').exists()).toBe(false)
  })

  it.each([
    ['light', light],
    ['dark', dark],
  ])('keeps the group and project edges distinct and at least 3:1 against their fill in %s', (_, vars) => {
    const groupEdge = vars['--accent-text']
    const groupFill = vars['--accent-tint']
    const projectEdge = vars['--border-strong']
    const projectFill = vars['--surface-2']
    expect(groupEdge).toBeDefined()
    expect(projectEdge).toBeDefined()
    expect(groupEdge).not.toBe(projectEdge)
    expect(contrast(groupEdge, groupFill)).toBeGreaterThanOrEqual(3)
    expect(contrast(projectEdge, projectFill)).toBeGreaterThanOrEqual(3)
    for (const surface of ['--surface-0', '--surface-1', '--surface-2']) {
      expect(contrast(groupEdge, vars[surface]), surface).toBeGreaterThanOrEqual(3)
      expect(contrast(projectEdge, vars[surface]), surface).toBeGreaterThanOrEqual(3)
    }
  })

  it('takes its edge and fill from tokens, not hard-coded colors', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/OriginBadge.vue'), 'utf8')
    const style = sfc.slice(sfc.indexOf('<style'))
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })
})
