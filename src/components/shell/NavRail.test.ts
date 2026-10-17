import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Clock, Database, FolderOpen, LayoutGrid, PenLine, Settings, Share2, SlidersHorizontal } from 'lucide-vue-next'
import NavRail, { type NavItem } from './NavRail.vue'

const top: NavItem[] = [
  { id: 'overview', label: '概覽 Overview', icon: LayoutGrid },
  { id: 'write', label: '寫作 Write', icon: PenLine },
  { id: 'library', label: '設定庫 Library', icon: Database },
  { id: 'timeline', label: '時間軸 Timeline', icon: Clock },
  { id: 'graph', label: '關係圖 Graph', icon: Share2 },
]

const bottom: NavItem[] = [
  { id: 'projects', label: '專案 Projects', icon: FolderOpen },
  { id: 'project-settings', label: '專案設定 Project Settings', icon: SlidersHorizontal },
  { id: 'global-settings', label: '全域設定 Global Settings', icon: Settings },
]

const mountRail = (current = 'write') => mount(NavRail, { props: { top, bottom, current } })

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('NavRail', () => {
  it('renders the top group, then the bottom group, in order', () => {
    const labels = mountRail().findAll('button').map((b) => b.attributes('aria-label'))
    expect(labels).toEqual([...top, ...bottom].map((i) => i.label))
  })

  it('marks only the current item with aria-current="page"', () => {
    const current = mountRail('library').findAll('[aria-current="page"]')
    expect(current).toHaveLength(1)
    expect(current[0].attributes('aria-label')).toBe('設定庫 Library')
  })

  it('emits select with the item id on click', async () => {
    const wrapper = mountRail()
    await wrapper.findAll('button')[4].trigger('click')
    expect(wrapper.emitted('select')).toEqual([['graph']])
  })

  it('gives every button an aria-label', () => {
    const buttons = mountRail().findAll('button')
    expect(buttons.length).toBeGreaterThan(0)
    for (const b of buttons) expect(b.attributes('aria-label')).toBeTruthy()
  })
})

describe('NavRail tint', () => {
  const mountTinted = (tinted: boolean) => mount(NavRail, { props: { top, bottom, current: 'write', tinted } })

  it('adds the tint class only when tinted', () => {
    expect(mountTinted(true).classes()).toContain('nl-rail--tinted')
    expect(mountTinted(false).classes()).not.toContain('nl-rail--tinted')
    expect(mountRail().classes()).not.toContain('nl-rail--tinted')
  })

  it('keeps every aria-label unchanged when tinted', () => {
    const labels = mountTinted(true).findAll('button').map((b) => b.attributes('aria-label'))
    expect(labels).toEqual([...top, ...bottom].map((i) => i.label))
  })

  it('tints the accent on the first top item through the accent token', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/shell/NavRail.vue'), 'utf8')
    const rule = source.match(/\.nl-rail--tinted > \.nl-rail__item:first-child \{([^}]*)\}/)?.[1] ?? ''
    expect(rule).toContain('var(--accent)')
    expect(rule).not.toMatch(/#|rgb|hsl/)
  })
})
