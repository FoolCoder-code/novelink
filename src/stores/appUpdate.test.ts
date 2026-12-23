import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { relaunch } from '@tauri-apps/plugin-process'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { getSetting } from '@/api/registry'
import { START_DELAY_MS, useAppUpdateStore } from './appUpdate'
import { useDirtyStore } from './dirty'
import { useToastStore } from './toast'

vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn() }))
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: vi.fn() }))
vi.mock('@/api/registry')
vi.mock('@/log', () => ({ logError: vi.fn(), logInfo: vi.fn() }))

const update = (version: string) =>
  ({
    version,
    download: vi.fn(async (report: (e: unknown) => void) => {
      report({ event: 'Started', data: { contentLength: 200 } })
      report({ event: 'Progress', data: { chunkLength: 50 } })
    }),
    install: vi.fn(async () => {}),
  }) as unknown as Update

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})
afterEach(() => vi.useRealTimers())

it('tells of a new version in the status bar after a quiet check, and of none without a word', async () => {
  const store = useAppUpdateStore()
  vi.mocked(check).mockResolvedValue(update('0.1.2'))
  await store.lookFor(true)
  expect([store.state, store.version]).toEqual(['available', '0.1.2'])
  expect(useToastStore().current?.text).toContain('0.1.2')
  useToastStore().clear()
  vi.mocked(check).mockResolvedValue(null)
  await store.lookFor(true)
  expect(store.state).toBe('latest')
  expect(useToastStore().current).toBeNull()
})

it('keeps a failed quiet check out of the status bar, and reports one the user asked for', async () => {
  const store = useAppUpdateStore()
  vi.mocked(check).mockRejectedValue(new Error('offline'))
  await store.lookFor(true)
  expect([store.state, useToastStore().current]).toEqual(['failed', null])
  await store.lookFor(false)
  expect(useToastStore().current?.kind).toBe('error')
})

it('checks once after start, later, and only while the setting is on', async () => {
  vi.useFakeTimers()
  vi.mocked(check).mockResolvedValue(null)
  vi.mocked(getSetting).mockResolvedValue(null)
  const started = useAppUpdateStore().checkOnStart()
  await vi.advanceTimersByTimeAsync(START_DELAY_MS - 10)
  expect(check).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(20)
  await started
  expect(check).toHaveBeenCalledTimes(1)
  vi.mocked(getSetting).mockResolvedValue('false')
  setActivePinia(createPinia())
  await useAppUpdateStore().checkOnStart()
  expect(check).toHaveBeenCalledTimes(1)
})

it('downloads in the background without asking or restarting, then installs only when asked', async () => {
  const store = useAppUpdateStore()
  const found = update('0.1.2')
  vi.mocked(check).mockResolvedValue(found)
  await store.lookFor(false)
  const confirm = vi.spyOn(useDirtyStore(), 'confirmDiscard').mockResolvedValue(false)
  await store.download()
  expect(store.state).toBe('ready')
  expect(store.progress).toBe(0.25)
  expect(confirm).not.toHaveBeenCalled()
  expect(found.install).not.toHaveBeenCalled()
  expect(relaunch).not.toHaveBeenCalled()
  await store.lookFor(true)
  expect(store.state).toBe('ready')
  await store.install()
  expect(confirm).toHaveBeenCalled()
  expect(found.install).not.toHaveBeenCalled()
  confirm.mockResolvedValue(true)
  await store.install()
  expect(found.install).toHaveBeenCalled()
  expect(relaunch).toHaveBeenCalled()
})

it('goes back to available when a download fails, and logs the real reason', async () => {
  const { logError } = await import('@/log')
  const store = useAppUpdateStore()
  const found = update('0.1.2')
  vi.mocked(found.download).mockRejectedValue('signature mismatch')
  vi.mocked(check).mockResolvedValue(found)
  await store.lookFor(false)
  await store.download()
  expect(store.state).toBe('available')
  expect(useToastStore().current?.kind).toBe('error')
  expect(vi.mocked(logError).mock.calls.some(([line]) => String(line).includes('signature mismatch'))).toBe(true)
})
