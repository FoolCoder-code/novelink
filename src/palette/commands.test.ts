import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionCommands, filterCommands, type PaletteContext } from './commands'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

function context(overrides: Partial<PaletteContext> = {}): PaletteContext {
  return {
    scope: 'project',
    hasSession: true,
    versionMode: null,
    canSwitchVersion: false,
    navigate: vi.fn(),
    toggleTheme: vi.fn(),
    switchVersion: vi.fn(),
    undo: vi.fn(),
    ...overrides,
  }
}

const zh = (zhText: string) => zhText

describe('actionCommands', () => {
  it('lists project nav items in order, then theme and version', () => {
    const ids = actionCommands('project').map((c) => c.id)
    expect(ids).toEqual([
      'nav-overview',
      'nav-db',
      'nav-timeline',
      'nav-graph',
      'nav-projects',
      'nav-project-settings',
      'nav-global-settings',
      'undo',
      'redo',
      'toggle-theme',
      'switch-version',
    ])
  })

  it('uses the group settings item in group scope', () => {
    const ids = actionCommands('group').map((c) => c.id)
    expect(ids).toContain('nav-group-settings')
    expect(ids).not.toContain('nav-project-settings')
  })

  it('puts every command in the actions section', () => {
    expect(actionCommands('project').every((c) => c.section === 'actions')).toBe(true)
  })
})

describe('filterCommands', () => {
  it('keeps every available command for an empty query', () => {
    const all = actionCommands('project')
    expect(filterCommands(all, '  ', context({ canSwitchVersion: true }), zh)).toHaveLength(all.length)
  })

  it('matches on label text in the active language', () => {
    const found = filterCommands(actionCommands('project'), '時間', context(), zh)
    expect(found.map((c) => c.id)).toEqual(['nav-timeline'])
  })

  it('matches on keywords, ignoring case', () => {
    const found = filterCommands(actionCommands('project'), 'DARK', context(), zh)
    expect(found.map((c) => c.id)).toEqual(['toggle-theme'])
  })

  it('hides a command whose availability is false', () => {
    const found = filterCommands(actionCommands('project'), 'version', context({ canSwitchVersion: false }), zh)
    expect(found).toEqual([])
  })

  it('hides session nav items when there is no session, but keeps projects and global settings', () => {
    const found = filterCommands(actionCommands('project'), '', context({ hasSession: false }), zh)
    expect(found.map((c) => c.id)).toEqual(['nav-projects', 'nav-global-settings', 'toggle-theme'])
  })
})

describe('command runs', () => {
  it('navigates through the context so the router guards run', () => {
    const ctx = context()
    const overview = actionCommands('project').find((c) => c.id === 'nav-overview')!
    overview.run(ctx)
    expect(ctx.navigate).toHaveBeenCalledWith('/overview')
  })

  it('navigates group items to their group paths', () => {
    const ctx = context({ scope: 'group' })
    actionCommands('group').find((c) => c.id === 'nav-db')!.run(ctx)
    expect(ctx.navigate).toHaveBeenCalledWith('/group/db')
  })

  it('undoes and redoes through the context, and offers neither in a group window', () => {
    const ctx = context()
    actionCommands('project').find((c) => c.id === 'undo')!.run(ctx)
    actionCommands('project').find((c) => c.id === 'redo')!.run(ctx)
    expect(vi.mocked(ctx.undo).mock.calls).toEqual([[false], [true]])
    expect(filterCommands(actionCommands('group'), 'undo', context({ scope: 'group' }), zh)).toEqual([])
  })

  it('toggles the theme through the context', () => {
    const ctx = context()
    actionCommands('project').find((c) => c.id === 'toggle-theme')!.run(ctx)
    expect(ctx.toggleTheme).toHaveBeenCalledOnce()
  })

  it('switches version only when a counterpart exists, with a label for each direction', () => {
    const commands = actionCommands('project')
    const version = commands.find((c) => c.id === 'switch-version')!
    expect(version.available(context({ canSwitchVersion: false }))).toBe(false)
    const toGroup = context({ canSwitchVersion: true, versionMode: 'toGroup' })
    const toProject = context({ canSwitchVersion: true, versionMode: 'toProject' })
    expect(version.label(zh, toGroup)).toBe('切換到群組 View')
    expect(version.label(zh, toProject)).toBe('切換到專案 View')
    version.run(toGroup)
    expect(toGroup.switchVersion).toHaveBeenCalledOnce()
  })
})
