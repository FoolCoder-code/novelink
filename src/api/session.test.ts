import { beforeEach, expect, it, vi } from 'vitest'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('./ipc', () => ({ call }))

import {
  closeSession,
  createGroupSession,
  createProjectSession,
  openGroupSession,
  openProjectSession,
  sessionInfo,
} from './session'

beforeEach(() => call.mockReset())

it('creates a group session', async () => {
  await createGroupSession('/g.db', 'G')
  expect(call).toHaveBeenCalledWith('session_create_group', { path: '/g.db', name: 'G' })
})

it('creates a project session, with null for no group', async () => {
  await createProjectSession('/p.db', 'P', null)
  expect(call).toHaveBeenCalledWith('session_create_project', {
    path: '/p.db',
    name: 'P',
    groupPath: null,
  })
})

it('creates a project session attached to a group', async () => {
  await createProjectSession('/p.db', 'P', '/g.db')
  expect(call).toHaveBeenCalledWith('session_create_project', {
    path: '/p.db',
    name: 'P',
    groupPath: '/g.db',
  })
})

it('opens a group session', async () => {
  await openGroupSession('/g.db')
  expect(call).toHaveBeenCalledWith('session_open_group', { path: '/g.db' })
})

it('opens a project session', async () => {
  await openProjectSession('/p.db')
  expect(call).toHaveBeenCalledWith('session_open_project', { path: '/p.db' })
})

it('reads the session info', async () => {
  await sessionInfo()
  expect(call).toHaveBeenCalledWith('session_info')
})

it('closes the session', async () => {
  await closeSession()
  expect(call).toHaveBeenCalledWith('session_close')
})

it('returns the result of the call', async () => {
  const info = { kind: 'group', path: '/g.db', id: 'x', name: 'G', groupStatus: null }
  call.mockResolvedValue(info)
  await expect(openGroupSession('/g.db')).resolves.toEqual(info)
})
