import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  closeSession,
  createGroupSession,
  createProjectSession,
  openGroupSession,
  openProjectSession,
  sessionInfo,
  type SessionInfo,
} from '@/api/session'
import { useDirtyStore } from '@/stores/dirty'
import { useSessionStore } from './session'

vi.mock('@/api/session')

const project: SessionInfo = {
  kind: 'project',
  path: '/p/novel',
  id: 'p1',
  name: '長篇 Novel',
  groupStatus: 'none',
  groupId: null,
  groupFolder: null,
}

const group: SessionInfo = {
  kind: 'group',
  path: '/g/world',
  id: 'g1',
  name: '世界觀 World',
  groupStatus: null,
  groupId: null,
  groupFolder: null,
}

const noSession = { code: 'noSession', message: 'no session' }

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('session store', () => {
  it('hydrates an open session and derives its getters', async () => {
    vi.mocked(sessionInfo).mockResolvedValue(group)
    const store = useSessionStore()
    await store.hydrate()
    expect(store.info).toEqual(group)
    expect(store.hydrated).toBe(true)
    expect(store.hasSession).toBe(true)
    expect(store.kind).toBe('group')
    expect(store.scope).toBe('group')
    expect(store.title).toBe('世界觀 World')
  })

  it('treats a project session as project scope', async () => {
    vi.mocked(sessionInfo).mockResolvedValue(project)
    const store = useSessionStore()
    await store.hydrate()
    expect(store.kind).toBe('project')
    expect(store.scope).toBe('project')
  })

  it('clears info and marks hydrated when no session is open', async () => {
    vi.mocked(sessionInfo).mockRejectedValue(noSession)
    const store = useSessionStore()
    await store.hydrate()
    expect(store.info).toBeNull()
    expect(store.hydrated).toBe(true)
    expect(store.hasSession).toBe(false)
    expect(store.kind).toBeNull()
    expect(store.scope).toBe('project')
    expect(store.title).toBeUndefined()
  })

  it('rethrows other hydrate errors and stays unhydrated', async () => {
    const boom = { code: 'sqlite', message: 'disk' }
    vi.mocked(sessionInfo).mockRejectedValue(boom)
    const store = useSessionStore()
    await expect(store.hydrate()).rejects.toEqual(boom)
    expect(store.hydrated).toBe(false)
  })

  it('shares one request between concurrent hydrate calls', async () => {
    vi.mocked(sessionInfo).mockResolvedValue(project)
    const store = useSessionStore()
    await Promise.all([store.hydrate(), store.hydrate(), store.ensureHydrated()])
    expect(sessionInfo).toHaveBeenCalledTimes(1)
  })

  it('calls the backend only once through ensureHydrated', async () => {
    vi.mocked(sessionInfo).mockResolvedValue(project)
    const store = useSessionStore()
    await store.ensureHydrated()
    await store.ensureHydrated()
    expect(sessionInfo).toHaveBeenCalledTimes(1)
  })

  it('sets info when a project is opened', async () => {
    vi.mocked(openProjectSession).mockResolvedValue(project)
    const store = useSessionStore()
    await store.openProject('/p/novel')
    expect(openProjectSession).toHaveBeenCalledWith('/p/novel')
    expect(store.info).toEqual(project)
  })

  it('sets info when a group is opened', async () => {
    vi.mocked(openGroupSession).mockResolvedValue(group)
    const store = useSessionStore()
    await store.openGroup('/g/world')
    expect(store.info).toEqual(group)
  })

  it('sets info when a project is created', async () => {
    vi.mocked(createProjectSession).mockResolvedValue(project)
    const store = useSessionStore()
    await store.createProject('/p/novel', '長篇 Novel', null, 'novel')
    expect(createProjectSession).toHaveBeenCalledWith('/p/novel', '長篇 Novel', null, 'novel', true)
    expect(store.info).toEqual(project)
  })

  it('creates without opening when open is false and skips the unsaved-changes check', async () => {
    vi.mocked(createProjectSession).mockResolvedValue(project)
    vi.mocked(createGroupSession).mockResolvedValue(group)
    const store = useSessionStore()
    store.info = group
    const dirty = useDirtyStore()
    dirty.register('entry', { save: vi.fn(() => Promise.resolve()), discard: vi.fn() })
    dirty.setDirty('entry', true)
    const confirm = vi.spyOn(dirty, 'confirmDiscard')
    expect(await store.createProject('/p/novel', '長篇 Novel', null, 'novel', false)).toBe(true)
    expect(await store.createGroup('/g/world', '世界觀 World', false)).toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(createProjectSession).toHaveBeenCalledWith('/p/novel', '長篇 Novel', null, 'novel', false)
    expect(createGroupSession).toHaveBeenCalledWith('/g/world', '世界觀 World', false)
    expect(store.info).toEqual(group)
  })

  it('sets info when a group is created', async () => {
    vi.mocked(createGroupSession).mockResolvedValue(group)
    const store = useSessionStore()
    await store.createGroup('/g/world', '世界觀 World')
    expect(store.info).toEqual(group)
  })

  it('leaves info unchanged when an open fails', async () => {
    vi.mocked(openProjectSession).mockRejectedValue({ code: 'notFound', message: 'missing' })
    const store = useSessionStore()
    store.info = group
    await expect(store.openProject('/nope')).rejects.toEqual({ code: 'notFound', message: 'missing' })
    expect(store.info).toEqual(group)
  })

  it('clears info when closed', async () => {
    vi.mocked(closeSession).mockResolvedValue(undefined)
    const store = useSessionStore()
    store.info = project
    expect(await store.close()).toBe(true)
    expect(closeSession).toHaveBeenCalledTimes(1)
    expect(store.info).toBeNull()
  })

  it('returns true from each action when nothing is dirty', async () => {
    vi.mocked(openProjectSession).mockResolvedValue(project)
    vi.mocked(createGroupSession).mockResolvedValue(group)
    const store = useSessionStore()
    expect(await store.openProject('/p/novel')).toBe(true)
    expect(await store.createGroup('/g/world', '世界觀 World')).toBe(true)
  })
})

type SessionStore = ReturnType<typeof useSessionStore>

const guarded: Record<string, { run: (s: SessionStore) => Promise<unknown>; mock: () => void; fn: unknown }> = {
  openProject: {
    run: (s) => s.openProject('/p/novel'),
    mock: () => vi.mocked(openProjectSession).mockResolvedValue(project),
    fn: openProjectSession,
  },
  openGroup: {
    run: (s) => s.openGroup('/g/world'),
    mock: () => vi.mocked(openGroupSession).mockResolvedValue(group),
    fn: openGroupSession,
  },
  createProject: {
    run: (s) => s.createProject('/p/novel', '長篇 Novel', null, 'novel'),
    mock: () => vi.mocked(createProjectSession).mockResolvedValue(project),
    fn: createProjectSession,
  },
  createGroup: {
    run: (s) => s.createGroup('/g/world', '世界觀 World'),
    mock: () => vi.mocked(createGroupSession).mockResolvedValue(group),
    fn: createGroupSession,
  },
  close: {
    run: (s) => s.close(),
    mock: () => vi.mocked(closeSession).mockResolvedValue(undefined),
    fn: closeSession,
  },
}

describe('session store unsaved-change guard', () => {
  for (const [name, action] of Object.entries(guarded)) {
    it(`${name} aborts when the user cancels the dialog`, async () => {
      action.mock()
      const store = useSessionStore()
      store.info = group
      const dirty = useDirtyStore()
      const page = { save: vi.fn(() => Promise.resolve()), discard: vi.fn() }
      dirty.register('entry', page)
      dirty.setDirty('entry', true)
      const result = action.run(store)
      await vi.waitFor(() => expect(dirty.confirmOpen).toBe(true))
      dirty.answer('cancel')
      expect(await result).toBe(false)
      expect(action.fn).not.toHaveBeenCalled()
      expect(store.info).toEqual(group)
      expect(page.discard).not.toHaveBeenCalled()
    })

    it(`${name} proceeds when the user discards`, async () => {
      action.mock()
      const store = useSessionStore()
      store.info = group
      const dirty = useDirtyStore()
      const page = { save: vi.fn(() => Promise.resolve()), discard: vi.fn() }
      dirty.register('entry', page)
      dirty.setDirty('entry', true)
      const result = action.run(store)
      await vi.waitFor(() => expect(dirty.confirmOpen).toBe(true))
      dirty.answer('discard')
      expect(await result).toBe(true)
      expect(page.discard).toHaveBeenCalledTimes(1)
      expect(action.fn).toHaveBeenCalledTimes(1)
    })
  }
})
