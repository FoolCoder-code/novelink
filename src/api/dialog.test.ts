import { beforeEach, expect, it, vi } from 'vitest'

const { open } = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open }))

import { pickFolder } from './dialog'

beforeEach(() => open.mockReset())

it('returns the chosen folder', async () => {
  open.mockResolvedValue('/books/a')
  await expect(pickFolder()).resolves.toBe('/books/a')
})

it('returns null when the dialog is cancelled', async () => {
  open.mockResolvedValue(null)
  await expect(pickFolder()).resolves.toBeNull()
})

it('opens a single directory picker with the title', async () => {
  open.mockResolvedValue(null)
  await pickFolder('選擇專案資料夾')
  expect(open).toHaveBeenCalledWith({ directory: true, multiple: false, title: '選擇專案資料夾' })
})
