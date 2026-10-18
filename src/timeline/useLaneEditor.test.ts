import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createLane, deleteLane, listLanes, renameLane, reorderLanes, type Lane } from '@/api/timeline'
import { useConfirmStore } from '@/stores/confirm'
import { useLaneEditor } from './useLaneEditor'

vi.mock('@/api/timeline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/timeline')>()),
  createLane: vi.fn(),
  deleteLane: vi.fn(),
  listLanes: vi.fn(),
  renameLane: vi.fn(),
  reorderLanes: vi.fn(),
}))

const OWN: Lane[] = [
  { id: 'a', name: 'Alpha', sort: 0, origin: 'own' },
  { id: 'b', name: 'Beta', sort: 1, origin: 'own' },
]

function setup(lanes: Lane[] = OWN) {
  const deps = {
    lanes: ref(lanes),
    hiddenLanes: ref<string[]>([]),
    leavePanel: vi.fn(async () => true),
    reload: vi.fn(async () => {}),
  }
  return { deps, editor: useLaneEditor(deps) }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.mocked(createLane).mockReset().mockResolvedValue(undefined as never)
  vi.mocked(deleteLane).mockReset().mockResolvedValue(undefined as never)
  vi.mocked(listLanes).mockReset()
  vi.mocked(renameLane).mockReset().mockResolvedValue(undefined as never)
  vi.mocked(reorderLanes).mockReset().mockResolvedValue(undefined as never)
})

describe('useLaneEditor', () => {
  it('opens the lane form only after the event panel settles', async () => {
    const { deps, editor } = setup()
    deps.leavePanel.mockResolvedValueOnce(false)
    await editor.openLaneForm()
    expect(editor.laneFormOpen.value).toBe(false)

    await editor.openLaneForm()
    expect(editor.laneFormOpen.value).toBe(true)
  })

  it('rejects an empty lane name without creating it', async () => {
    const { editor } = setup()
    editor.newLaneName.value = '   '
    await editor.addLane()

    expect(editor.laneNameInvalid.value).toBe(true)
    expect(createLane).not.toHaveBeenCalled()
  })

  it('rejects a name another lane already uses, ignoring case', async () => {
    const { editor } = setup()
    editor.newLaneName.value = ' alpha '
    await editor.addLane()

    expect(editor.laneNameInvalid.value).toBe(true)
    expect(createLane).not.toHaveBeenCalled()
  })

  it('creates a lane, closes the form and reloads the lane list', async () => {
    const { editor } = setup()
    const next = [...OWN, { id: 'c', name: 'Gamma', sort: 2, origin: 'own' as const }]
    vi.mocked(listLanes).mockResolvedValueOnce(next)
    await editor.openLaneForm()
    editor.newLaneName.value = 'Gamma'
    await editor.addLane()

    expect(createLane).toHaveBeenCalledWith('Gamma')
    expect(editor.laneFormOpen.value).toBe(false)
    expect(editor.newLaneName.value).toBe('')
  })

  it('toggles a lane in and out of the hidden set', () => {
    const { deps, editor } = setup()
    editor.toggleLane('a')
    expect(deps.hiddenLanes.value).toEqual(['a'])

    editor.toggleLane('a')
    expect(deps.hiddenLanes.value).toEqual([])
  })

  it('reorders own lanes one step and reloads', async () => {
    const { deps, editor } = setup()
    await editor.moveLane('a', 1)

    expect(reorderLanes).toHaveBeenCalledWith(['b', 'a'])
    expect(deps.reload).toHaveBeenCalledOnce()
  })

  it('does not move a lane past either end', async () => {
    const { editor } = setup()
    await editor.moveLane('a', -1)

    expect(reorderLanes).not.toHaveBeenCalled()
  })

  it('renames a lane and marks the duplicate name without writing', async () => {
    const { editor } = setup()
    await editor.renameLaneTo('a', 'Beta')

    expect(editor.renameInvalidId.value).toBe('a')
    expect(renameLane).not.toHaveBeenCalled()
  })

  it('renames a lane to a free name', async () => {
    const { deps, editor } = setup()
    await editor.renameLaneTo('a', ' Delta ')

    expect(renameLane).toHaveBeenCalledWith('a', 'Delta')
    expect(deps.reload).toHaveBeenCalledOnce()
  })

  it('deletes a confirmed lane and unhides it', async () => {
    const { deps, editor } = setup()
    deps.hiddenLanes.value = ['a', 'b']
    vi.spyOn(useConfirmStore(), 'ask').mockResolvedValue(true)
    await editor.removeLane('a')

    expect(deleteLane).toHaveBeenCalledWith('a')
    expect(deps.hiddenLanes.value).toEqual(['b'])
  })

  it('keeps the lane when the deletion is not confirmed', async () => {
    const { editor } = setup()
    vi.spyOn(useConfirmStore(), 'ask').mockResolvedValue(false)
    await editor.removeLane('a')

    expect(deleteLane).not.toHaveBeenCalled()
  })
})
