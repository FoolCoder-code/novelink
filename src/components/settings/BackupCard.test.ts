import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBackupState, restoreBackup, setBackup, type BackupState } from '@/api/backup'
import { useConfirmStore } from '@/stores/confirm'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import { useUndoStore } from '@/stores/undo'
import BackupCard from './BackupCard.vue'

vi.mock('@/api/backup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/backup')>()),
  getBackupState: vi.fn(),
  setBackup: vi.fn(),
  restoreBackup: vi.fn(),
}))

const newer = new Date(2026, 11, 26, 9, 5).getTime()
const older = new Date(2026, 11, 25, 21, 30).getTime()
const state: BackupState = {
  enabled: true,
  intervalMinutes: 15,
  backups: [
    { name: 'novelink-2-b.db', createdMs: newer, size: 2_500_000, kept: false },
    { name: 'novelink-1-a.db', createdMs: older, size: 300_000, kept: false },
  ],
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getBackupState).mockResolvedValue(structuredClone(state))
  vi.mocked(setBackup).mockImplementation(async (patch) => ({ ...structuredClone(state), ...patch }))
  vi.mocked(restoreBackup).mockResolvedValue(structuredClone(state))
})

async function mountCard() {
  const wrapper = mount(BackupCard, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

const rowNames = (wrapper: Awaited<ReturnType<typeof mountCard>>) => wrapper.findAll('.nl-item__name').map((n) => n.text())

describe('BackupCard', () => {
  it('shows the switch, the interval and the backups newest first, with their sizes', async () => {
    const wrapper = await mountCard()
    expect(wrapper.get('#backup-enabled').attributes('aria-checked')).toBe('true')
    expect((wrapper.get('#backup-interval').element as HTMLSelectElement).value).toBe('15')
    expect(rowNames(wrapper)).toEqual(['2026/12/26 09:05', '2026/12/25 21:30'])
    expect(wrapper.findAll('.nl-item__end').map((n) => n.text())).toEqual(['2.4 MB', '293 KB'])
    expect(wrapper.find('.nl-settings-card__off').exists()).toBe(false)
  })

  it('lists and marks the backup made before a group change, with automatic backups off', async () => {
    const kept = { name: 'novelink-group-change-0-c.db', createdMs: older - 3_600_000, size: 1024, kept: true }
    vi.mocked(getBackupState).mockResolvedValue({ ...structuredClone(state), enabled: false, backups: [...structuredClone(state).backups, kept] })
    const wrapper = await mountCard()
    const names = rowNames(wrapper)
    expect(names.slice(0, 2)).toEqual(['2026/12/26 09:05', '2026/12/25 21:30'])
    expect(names[2]).toContain('2026/12/25 20:30（群組變更前）')
  })

  it('says the group link returns with the backup, and explains a restore that waits for another window', async () => {
    const wrapper = await mountCard()
    vi.mocked(restoreBackup).mockRejectedValue({ code: 'projectInUse', message: '' })
    await wrapper.get('.nl-item__trail button').trigger('click')
    const confirm = useConfirmStore()
    expect(confirm.request?.text).toContain('群組')
    confirm.answer(true)
    await flushPromises()
    expect(useToastStore().current?.text).toContain('另一個視窗')
  })

  it('saves the switch and the interval at once', async () => {
    const wrapper = await mountCard()
    await wrapper.get('#backup-enabled').trigger('click')
    expect(setBackup).toHaveBeenLastCalledWith({ enabled: false })
    await wrapper.get('#backup-interval').setValue('60')
    expect(setBackup).toHaveBeenLastCalledWith({ intervalMinutes: 60 })
  })

  it('says so when there are no backups yet', async () => {
    vi.mocked(getBackupState).mockResolvedValue({ ...state, backups: [] })
    const wrapper = await mountCard()
    expect(wrapper.find('.nl-help').exists()).toBe(true)
    expect(wrapper.findAll('.nl-item')).toHaveLength(0)
  })

  it('restores a backup only after the confirmation, then reloads the page and the session', async () => {
    const wrapper = await mountCard()
    const confirm = useConfirmStore()
    const session = vi.spyOn(useSessionStore(), 'hydrate').mockResolvedValue()
    const refresh = vi.spyOn(useUndoStore(), 'refresh').mockResolvedValue()
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValueOnce(false)
    const restore = () => wrapper.findAll('.nl-item button')[1]!.trigger('click')
    await restore()
    await flushPromises()
    expect(restoreBackup).not.toHaveBeenCalled()
    ask.mockResolvedValueOnce(true)
    await restore()
    await flushPromises()
    expect(restoreBackup).toHaveBeenCalledWith('novelink-1-a.db')
    expect(session).toHaveBeenCalled()
    expect(refresh).toHaveBeenCalled()
    expect(wrapper.emitted('restored')).toHaveLength(1)
    expect(useToastStore().current?.kind).toBe('success')
  })

  it('refuses to restore over unsaved edits on the page', async () => {
    const wrapper = await mountCard()
    const { useDirtyStore } = await import('@/stores/dirty')
    const dirty = useDirtyStore()
    dirty.register('form', { save: async () => {}, discard: () => {} })
    dirty.setDirty('form', true)
    const ask = vi.spyOn(useConfirmStore(), 'ask')
    await wrapper.findAll('.nl-item button')[0]!.trigger('click')
    expect(ask).not.toHaveBeenCalled()
    expect(restoreBackup).not.toHaveBeenCalled()
  })

  it('shows in one line that pictures are not backed up', async () => {
    const wrapper = await mountCard()
    expect(wrapper.text()).toContain('assets')
  })

  it('lists the oldest first when asked', async () => {
    const wrapper = await mountCard()
    wrapper.findComponent({ name: 'ViewBar' }).vm.$emit('update:sort', 'oldest')
    await flushPromises()
    expect(rowNames(wrapper)).toEqual(['2026/12/25 21:30', '2026/12/26 09:05'])
  })
})
