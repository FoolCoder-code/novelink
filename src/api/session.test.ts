import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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

it.each([
  ['creates a group session', () => createGroupSession('/g', 'G'), 'session_create_group', { folder: '/g', name: 'G', open: true }],
  [
    'creates a group without opening it',
    () => createGroupSession('/g', 'G', false),
    'session_create_group',
    { folder: '/g', name: 'G', open: false },
  ],
  [
    'creates a project session, with null for no group',
    () => createProjectSession('/p', 'P', null, 'blank'),
    'session_create_project',
    { folder: '/p', name: 'P', groupFolder: null, template: 'blank', open: true },
  ],
  [
    'creates a project without opening it',
    () => createProjectSession('/p', 'P', '/g', 'short', false),
    'session_create_project',
    { folder: '/p', name: 'P', groupFolder: '/g', template: 'short', open: false },
  ],
  [
    'creates a project session attached to a group',
    () => createProjectSession('/p', 'P', '/g', 'novel'),
    'session_create_project',
    { folder: '/p', name: 'P', groupFolder: '/g', template: 'novel', open: true },
  ],
  ['opens a group session', () => openGroupSession('/g'), 'session_open_group', { folder: '/g' }],
  ['opens a project session', () => openProjectSession('/p'), 'session_open_project', { folder: '/p' }],
])('%s', async (_name, run, command, args) => {
  await run()
  expect(call).toHaveBeenCalledWith(command, args)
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
  const info = { kind: 'group', path: '/g', id: 'x', name: 'G', groupStatus: null }
  call.mockResolvedValue(info)
  await expect(openGroupSession('/g')).resolves.toEqual(info)
})

const readSource = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
const sessionTs = readSource('src/api/session.ts')

it('wraps every #[tauri::command] in session/', () => {
  const dir = 'src-tauri/src/commands/session'
  const rust = readdirSync(join(process.cwd(), dir)).map((file) => readSource(`${dir}/${file}`)).join('\n')
  const names = [...rust.matchAll(/#\[tauri::command(?:\([^)]*\))?\][\s\S]*?fn (\w+)/g)].map((m) => m[1])
  expect(names).toHaveLength(6)
  for (const name of names) expect(sessionTs).toContain(`'${name}'`)
})

it('registers every command the wrappers call in lib.rs', async () => {
  call.mockResolvedValue(undefined)
  await createGroupSession('', '')
  await createProjectSession('', '', null, 'blank')
  await openGroupSession('')
  await openProjectSession('')
  await sessionInfo()
  await closeSession()
  const lib = readSource('src-tauri/src/lib.rs')
  const used = call.mock.calls.map((c) => c[0] as string)
  expect(used).toHaveLength(6)
  for (const name of used) expect(lib).toContain(`commands::session::${name}`)
})
