import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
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

const segments = () => wrapper!.findAll('.vs-seg__item')
const groupSeg = () => segments().find((s) => s.text() === '群組 Group')!
const projectSeg = () => segments().find((s) => s.text() === '專案 Project')!
// The menu opens on the body, outside the switch.
const page = new DOMWrapper(document.body)
const items = () => page.findAll('[role="menu"] [role="menuitem"]')

beforeEach(() => {
  vi.mocked(listRegistryProjects).mockReset()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

describe('VersionSwitch rendering', () => {
  it('leaves the segment size to the shared control sizing', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/VersionSwitch.vue'), 'utf8')
    expect(sfc).not.toMatch(/\.vs-seg__item[^{]*\{[^}]*\bwidth\s*:/)
  })

  it('renders nothing when the window has no group', async () => {
    await mountWith('/db', { ...projectInfo, groupStatus: 'none', groupId: null, groupFolder: null })
    expect(wrapper!.find('.vs').exists()).toBe(false)
  })

  it('shows both versions in a group labelled control, with 專案 current in a project window', async () => {
    await mountWith('/db', projectInfo)
    expect(wrapper!.find('[role="group"]').attributes('aria-label')).toBe('版本 Version')
    expect(segments().map((s) => s.text())).toEqual(['群組 Group', '專案 Project'])
    expect(projectSeg().attributes('aria-current')).toBe('true')
    expect(groupSeg().attributes('aria-current')).toBeUndefined()
    expect(groupSeg().attributes('aria-disabled')).toBeUndefined()
  })

  it('marks 群組 current in a group window', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('only')])
    await mountWith('/group/db', groupInfo)
    expect(groupSeg().attributes('aria-current')).toBe('true')
    expect(projectSeg().attributes('aria-current')).toBeUndefined()
    expect(projectSeg().attributes('aria-disabled')).toBeUndefined()
  })

  it('disables the group segment with the reason as title when the group is unavailable', async () => {
    const { session } = await mountWith('/db', { ...projectInfo, groupStatus: 'unavailable' })
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    expect(groupSeg().attributes('aria-disabled')).toBe('true')
    expect(groupSeg().attributes('title')).toBe('群組目前無法使用 The group is unavailable')
    await groupSeg().trigger('click')
    expect(open).not.toHaveBeenCalled()
  })

  it('disables the project segment in a group window without a member project', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([])
    await mountWith('/group/db', groupInfo)
    expect(projectSeg().attributes('aria-disabled')).toBe('true')
    expect(projectSeg().attributes('title')).toBe('沒有成員專案 No member project')
  })
})

describe('VersionSwitch direct switch', () => {
  it('switches to the group from a project window', async () => {
    const { session } = await mountWith('/db/char/e-group', projectInfo)
    const open = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    await groupSeg().trigger('click')
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/g/world')
  })

  it('switches the project from a group window with one candidate', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('only')])
    const { session } = await mountWith('/group/timeline', groupInfo)
    const open = vi.spyOn(session, 'openProject').mockResolvedValue(true)
    await projectSeg().trigger('click')
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/p/only')
    expect(page.find('[role="menu"]').exists()).toBe(false)
    expect(projectSeg().attributes('aria-haspopup')).toBeUndefined()
  })

  it('does nothing when the current version is clicked', async () => {
    vi.mocked(listRegistryProjects).mockResolvedValue([record('only')])
    const { session } = await mountWith('/db', projectInfo)
    const openGroup = vi.spyOn(session, 'openGroup').mockResolvedValue(true)
    const openProject = vi.spyOn(session, 'openProject').mockResolvedValue(true)
    await projectSeg().trigger('click')
    await flushPromises()
    expect(openGroup).not.toHaveBeenCalled()
    expect(openProject).not.toHaveBeenCalled()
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
    await projectSeg().trigger('click')
    await flushPromises()
    return session
  }

  it('shows the candidates in order of last opened', async () => {
    await openMenu()
    expect(projectSeg().attributes('aria-haspopup')).toBe('menu')
    expect(projectSeg().attributes('aria-expanded')).toBe('true')
    expect(items().map((i) => i.text())).toEqual(['專案 new', '專案 mid', '專案 old'])
  })

  it('opens the menu on the body above every layer', async () => {
    await openMenu()
    expect(page.get('[role="menu"]').element.parentElement).toBe(document.body)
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
    expect(page.find('[role="menu"]').exists()).toBe(false)
  })

  it('closes with Escape and returns focus to the project segment', async () => {
    await openMenu()
    await items()[0].trigger('keydown', { key: 'Escape' })
    expect(page.find('[role="menu"]').exists()).toBe(false)
    expect(projectSeg().attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(projectSeg().element)
  })

  it('closes on an outside pointer down', async () => {
    await openMenu()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flushPromises()
    expect(page.find('[role="menu"]').exists()).toBe(false)
  })

  it('selects a project by click', async () => {
    const session = await openMenu()
    const open = vi.spyOn(session, 'openProject').mockResolvedValue(true)
    await items()[0].trigger('click')
    await flushPromises()
    expect(open).toHaveBeenCalledWith('/p/new')
  })
})
