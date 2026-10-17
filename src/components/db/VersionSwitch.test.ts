import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listRegistryProjects, type ProjectRecord } from '@/api/registry'
import type { SessionInfo } from '@/api/session'
import { useSessionStore } from '@/stores/session'
import VersionSwitch from './VersionSwitch.vue'

vi.mock('@/api/registry')
vi.mock('@/api/session')

const projectInfo: SessionInfo = {
  kind: 'project',
  path: '/p/novel',
  id: 'p1',
  name: '長篇 Novel',
  groupStatus: 'attached',
  groupId: 'g1',
  groupFolder: '/g/world',
}

const groupInfo: SessionInfo = {
  kind: 'group',
  path: '/g/world',
  id: 'g1',
  name: '世界 World',
  groupStatus: null,
  groupId: null,
  groupFolder: null,
}

function record(id: string, over: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id,
    path: `/p/${id}`,
    name: `專案 ${id}`,
    groupId: 'g1',
    archived: false,
    lastOpened: 0,
    wordCount: null,
    entryCount: null,
    missing: false,
    ...over,
  }
}

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
})

let wrapper: VueWrapper | undefined

async function mountWith(path: string, info: SessionInfo | null) {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.info = info
  await router.push(path)
  wrapper = mount(VersionSwitch, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return { session, wrapper }
}

const button = () => wrapper!.find('button')
const items = () => wrapper!.findAll('[role="menuitem"]')

beforeEach(() => {
  vi.mocked(listRegistryProjects).mockReset()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

describe('VersionSwitch rendering', () => {
  it('leaves the button size to the shared .nl-btn content sizing', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/VersionSwitch.vue'), 'utf8')
    expect(sfc).not.toMatch(/\.vs-btn[^{]*\{[^}]*\b(width|height)\s*:/)
  })

  it('renders nothing when the window has no group', async () => {
    await mountWith('/db', { ...projectInfo, groupStatus: 'none', groupId: null, groupFolder: null })
    expect(button().exists()).toBe(false)
  })

  it('labels the switch to the group in a project window', async () => {
    await mountWith('/db', projectInfo)
    const btn = button()
    expect(btn.text()).toBe('切換到群組版 Switch to Group')
    expect(btn.classes()).toEqual(expect.arrayContaining(['nl-btn', 'nl-btn--xs', 'nl-btn--secondary']))
    expect(btn.attributes('aria-haspopup')).toBeUndefined()
    expect(btn.attributes('aria-disabled')).toBeUndefined()
  })

  it('disables the switch with the reason as title when the group is unavailable', async () => {
    const { session } = await mountWith('/db', { ...projectInfo, groupStatus: 'unavailable' })
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    expect(button().attributes('aria-disabled')).toBe('true')
    expect(button().attributes('title')).toBe('群組目前無法使用 The group is unavailable')
    await button().trigger('click')
    expect(open).not.toHaveBeenCalled()
  })

  it('labels the switch to the project in a group window', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('only')])
    await mountWith('/group/db', groupInfo)
    expect(button().text()).toBe('切換到專案版 Switch to Project')
  })
})

describe('VersionSwitch direct switch', () => {
  it('switches the project from a group window with one candidate', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('only')])
    const { session } = await mountWith('/group/timeline', groupInfo)
    const open = vi.spyOn(session, 'openProject').mockResolvedValue(true)
    await button().trigger('click')
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/p/only')
    expect(button().attributes('aria-haspopup')).toBeUndefined()
    expect(wrapper!.find('[role="menu"]').exists()).toBe(false)
  })

  it('switches the group from a project window', async () => {
    const { session } = await mountWith('/db/char/e-group', projectInfo)
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await button().trigger('click')
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/g/world')
  })
})

describe('VersionSwitch menu', () => {
  beforeEach(() => {
    vi.mocked(listRegistryProjects).mockResolvedValue([
      record('old', { lastOpened: 1 }),
      record('new', { lastOpened: 9 }),
      record('mid', { lastOpened: 5 }),
    ])
  })

  async function openMenu() {
    const { session } = await mountWith('/group/db/char/e-group', groupInfo)
    await button().trigger('click')
    await flushPromises()
    return session
  }

  it('shows the candidates in order of last opened', async () => {
    await openMenu()
    expect(button().attributes('aria-haspopup')).toBe('menu')
    expect(button().attributes('aria-expanded')).toBe('true')
    expect(items().map((i) => i.text())).toEqual(['專案 new', '專案 mid', '專案 old'])
  })

  it('moves focus with the arrow, Home and End keys', async () => {
    await openMenu()
    expect(document.activeElement).toBe(items()[0].element)
    await items()[0].trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items()[1].element)
    await items()[1].trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items()[0].element)
    await items()[0].trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items()[2].element)
    await items()[2].trigger('keydown', { key: 'Home' })
    expect(document.activeElement).toBe(items()[0].element)
    await items()[0].trigger('keydown', { key: 'End' })
    expect(document.activeElement).toBe(items()[2].element)
  })

  it('selects the focused project with Enter', async () => {
    const session = await openMenu()
    const open = vi.spyOn(session, 'openProject').mockResolvedValue(true)
    await items()[1].trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/p/mid')
    expect(wrapper!.find('[role="menu"]').exists()).toBe(false)
  })

  it('closes with Escape and returns focus to the button', async () => {
    await openMenu()
    await items()[0].trigger('keydown', { key: 'Escape' })
    expect(wrapper!.find('[role="menu"]').exists()).toBe(false)
    expect(button().attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button().element)
  })

  it('closes on an outside pointer down', async () => {
    await openMenu()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flushPromises()
    expect(wrapper!.find('[role="menu"]').exists()).toBe(false)
  })

  it('selects a project by click', async () => {
    const session = await openMenu()
    const open = vi.spyOn(session, 'openProject').mockResolvedValue(true)
    await items()[0].trigger('click')
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/p/new')
  })
})
