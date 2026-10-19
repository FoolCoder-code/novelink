import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createLane, deleteLane, listLanes, reorderLanes, updateLane, type Lane } from '@/api/timeline'
import { useConfirmStore } from '@/stores/confirm'
import { useLaneEditor } from './useLaneEditor'

vi.mock('@/api/timeline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/timeline')>()),
  createLane: vi.fn(),
  deleteLane: vi.fn(),
  listLanes: vi.fn(),
  updateLane: vi.fn(),
  reorderLanes: vi.fn(),
}))

const OWN: Lane[] = [
  { rulesetId: 'gregorian', id: 'a', name: 'Alpha', sort: 0, shape: 'circle', color: null, origin: 'own' },
  { rulesetId: 'gregorian', id: 'b', name: 'Beta', sort: 1, shape: 'hexagon', color: 'entity-faction', origin: 'own' },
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
  vi.mocked(updateLane).mockReset().mockResolvedValue(undefined as never)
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
    await editor.saveLane()

    expect(editor.laneNameInvalid.value).toBe(true)
    expect(createLane).not.toHaveBeenCalled()
  })

  it('rejects a name another lane already uses, ignoring case', async () => {
    const { editor } = setup()
    editor.newLaneName.value = ' alpha '
    await editor.saveLane()

    expect(editor.laneNameInvalid.value).toBe(true)
    expect(createLane).not.toHaveBeenCalled()
  })

  it('creates a lane, closes the form and reloads the lane list', async () => {
    const { editor } = setup()
    const next = [...OWN, { id: 'c', name: 'Gamma', sort: 2, shape: 'circle' as const, color: null, origin: 'own' as const, rulesetId: 'gregorian' }]
    vi.mocked(listLanes).mockResolvedValueOnce(next)
    await editor.openLaneForm()
    editor.newLaneName.value = 'Gamma'
    await editor.saveLane()

    expect(createLane).toHaveBeenCalledWith('Gamma', 'circle', null, 'gregorian')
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
    expect(updateLane).not.toHaveBeenCalled()
  })

  it('renames a lane to a free name', async () => {
    const { deps, editor } = setup()
    await editor.renameLaneTo('a', ' Delta ')

    expect(updateLane).toHaveBeenCalledWith('a', 'Delta', 'circle', null, 'gregorian')
    expect(deps.reload).toHaveBeenCalledOnce()
  })

  it('deletes a confirmed lane and unhides it', async () => {
    const { deps, editor } = setup()
    deps.hiddenLanes.value = ['a', 'b']
    const ask = vi.spyOn(useConfirmStore(), 'ask').mockResolvedValue(true)
    await editor.removeLane('a')

    expect(ask.mock.calls[0][0].text).toContain('Its events become No lane.')
    expect(deleteLane).toHaveBeenCalledWith('a')
    expect(deps.hiddenLanes.value).toEqual(['b'])
  })

  it('keeps the lane when the deletion is not confirmed', async () => {
    const { editor } = setup()
    vi.spyOn(useConfirmStore(), 'ask').mockResolvedValue(false)
    await editor.removeLane('a')

    expect(deleteLane).not.toHaveBeenCalled()
  })

  it('edits an own lane in the form and keeps its appearance', async () => {
    const { editor } = setup()
    await editor.openLaneEdit('b')
    expect(editor.editingLaneId.value).toBe('b')
    expect(editor.newLaneShape.value).toBe('hexagon')
    expect(editor.laneFormDirty.value).toBe(false)

    editor.newLaneShape.value = 'diamond'
    expect(editor.laneFormDirty.value).toBe(true)
    await editor.saveLane()
    expect(updateLane).toHaveBeenCalledWith('b', 'Beta', 'diamond', 'entity-faction', 'gregorian')
    expect(createLane).not.toHaveBeenCalled()
  })

  it('creates a lane with the chosen shape and color', async () => {
    const { editor } = setup()
    await editor.openLaneForm()
    editor.newLaneName.value = 'Gamma'
    editor.newLaneShape.value = 'triangle'
    editor.newLaneColor.value = '#123456'
    await editor.saveLane()
    expect(createLane).toHaveBeenCalledWith('Gamma', 'triangle', '#123456', 'gregorian')
  })

  it('does not refuse an edit that keeps its own name', async () => {
    const { editor } = setup()
    await editor.openLaneEdit('a')
    await editor.saveLane()
    expect(updateLane).toHaveBeenCalledWith('a', 'Alpha', 'circle', null, 'gregorian')
  })
})

describe('useLaneEditor calendar', () => {
  it('creates a lane on the calendar chosen in the form, which starts on Gregorian', async () => {
    const { editor } = setup()
    await editor.openLaneForm()
    expect(editor.newLaneRulesetId.value).toBe('gregorian')

    editor.newLaneRulesetId.value = 'rs-harbor'
    expect(editor.laneFormDirty.value).toBe(true)
    editor.newLaneName.value = 'Gamma'
    await editor.saveLane()
    expect(createLane).toHaveBeenCalledWith('Gamma', 'circle', null, 'rs-harbor')
  })

  it('edits a lane without changing its calendar', async () => {
    const { editor } = setup([...OWN, { rulesetId: 'rs-harbor', id: 'h', name: 'Harbor', sort: 2, shape: 'circle', color: null, origin: 'own' }])
    await editor.openLaneEdit('h')
    expect(editor.newLaneRulesetId.value).toBe('rs-harbor')
    editor.newLaneName.value = 'Harbour'
    await editor.saveLane()
    expect(updateLane).toHaveBeenCalledWith('h', 'Harbour', 'circle', null, 'rs-harbor')
  })
})
