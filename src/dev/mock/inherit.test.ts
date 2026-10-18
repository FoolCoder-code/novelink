import { beforeEach, describe, expect, it } from 'vitest'
import { buildSampleWorld } from './fixtures'
import { HANDLERS, UNSUPPORTED, type MockIpcError } from './handlers'
import { NOT_INHERITED, ONE_WAY_SOURCE, PROJECT_ONLY } from './overlay'
import { createInvoke } from './tauri'

// r-customs-hgs is a group relation: e-customs (source) and e-hgs (target), bidirectional.
const GROUP_RELATION = 'r-customs-hgs'

function ownRelation(id: string, sourceEntryId: string, targetEntryId: string, bidirectional: boolean) {
  return { id, sourceEntryId, targetEntryId, kind: '同門', createdAt: 1, bidirectional, aliasesEnabled: true, origin: 'own' as const }
}

async function rejectionOf(promise: Promise<unknown>): Promise<MockIpcError> {
  try {
    await promise
  } catch (error) {
    return error as MockIpcError
  }
  throw new Error('expected a rejection')
}

describe('mock inheritance and relation overlay', () => {
  let invoke: ReturnType<typeof createInvoke>

  beforeEach(() => {
    invoke = createInvoke(HANDLERS, buildSampleWorld('project'), UNSUPPORTED)
  })

  it('starts with no entry inherited', async () => {
    expect(await invoke('entry_relations_inherited', { entryId: 'e-hgs' })).toBe(false)
  })

  it('marks a group entry inherited and reports it as inherited', async () => {
    expect(await invoke('entry_relations_inherit', { entryId: 'e-hgs' })).toBe(true)
    expect(await invoke('entry_relations_inherited', { entryId: 'e-hgs' })).toBe(true)
  })

  it('refuses to inherit an own entry as a group entry', async () => {
    const error = await rejectionOf(invoke('entry_relations_inherit', { entryId: 'e-linmo' }))
    expect(error.code).toBe('notFound')
  })

  it('refuses inheritance outside a project with a group', async () => {
    const group = createInvoke(HANDLERS, buildSampleWorld('group'), UNSUPPORTED)
    const error = await rejectionOf(group('entry_relations_inherit', { entryId: 'e-hgs' }))
    expect(error).toEqual({ code: 'invalid', message: PROJECT_ONLY })
  })

  it('refuses to delete a group relation until one of its ends is inherited', async () => {
    const error = await rejectionOf(invoke('relation_delete', { id: GROUP_RELATION }))
    expect(error).toEqual({ code: 'notFound', message: `${NOT_INHERITED}: relation ${GROUP_RELATION}` })
  })

  it('refuses to switch aliases of a group relation until one of its ends is inherited', async () => {
    const error = await rejectionOf(invoke('relation_set_aliases_enabled', { entryId: 'e-hgs', relationId: GROUP_RELATION, enabled: false }))
    expect(error).toEqual({ code: 'notFound', message: `${NOT_INHERITED}: relation ${GROUP_RELATION}` })
  })

  it('keeps an alias switch for the group relation across reads once an end is inherited', async () => {
    await invoke('entry_relations_inherit', { entryId: 'e-hgs' })
    const updated = (await invoke('relation_set_aliases_enabled', { entryId: 'e-hgs', relationId: GROUP_RELATION, enabled: false })) as { aliasesEnabled: boolean }
    expect(updated.aliasesEnabled).toBe(false)
    const relations = (await invoke('relations_for_entry', { entryId: 'e-hgs' })) as { id: string; aliasesEnabled: boolean }[]
    expect(relations.find((relation) => relation.id === GROUP_RELATION)?.aliasesEnabled).toBe(false)
    const ends = (await invoke('relation_ends_for_entry', { entryId: 'e-hgs' })) as { relation: { id: string; aliasesEnabled: boolean } }[]
    expect(ends.find((end) => end.relation.id === GROUP_RELATION)?.relation.aliasesEnabled).toBe(false)
  })

  it('deletes a group relation once an end is inherited, and reads drop it', async () => {
    await invoke('entry_relations_inherit', { entryId: 'e-hgs' })
    await invoke('relation_delete', { id: GROUP_RELATION })
    const relations = (await invoke('relations_for_entry', { entryId: 'e-hgs' })) as { id: string }[]
    expect(relations.map((relation) => relation.id)).not.toContain(GROUP_RELATION)
  })

  it('reports ends as editable and own-side only after the entry is inherited', async () => {
    const ends = async () =>
      (await invoke('relation_ends_for_entry', { entryId: 'e-hgs' })) as { relation: { id: string }; ownSide: string | null; editable: boolean }[]
    const before = (await ends()).find((end) => end.relation.id === GROUP_RELATION)
    expect(before).toMatchObject({ ownSide: null, editable: false })
    await invoke('entry_relations_inherit', { entryId: 'e-hgs' })
    const after = (await ends()).find((end) => end.relation.id === GROUP_RELATION)
    expect(after).toMatchObject({ ownSide: 'target', editable: true })
  })

  it('refuses a group alias on a side whose holder is not inherited', async () => {
    const error = await rejectionOf(invoke('relation_alias_add', { relationId: GROUP_RELATION, text: '舊友', side: 'target' }))
    expect(error).toEqual({ code: 'notFound', message: `${NOT_INHERITED}: relation alias side target` })
  })

  it('adds, renames and deletes an alias on an inherited group side', async () => {
    await invoke('entry_relations_inherit', { entryId: 'e-hgs' })
    const added = (await invoke('relation_alias_add', { relationId: GROUP_RELATION, text: '舊友', side: 'target' })) as {
      id: string
      text: string
    }
    const listed = (await invoke('relation_aliases_list', { relationId: GROUP_RELATION })) as { text: string }[]
    expect(listed.map((alias) => alias.text)).toContain('舊友')

    await invoke('relation_alias_rename', { id: added.id, text: '老友' })
    const renamed = (await invoke('relation_aliases_list', { relationId: GROUP_RELATION })) as { text: string }[]
    expect(renamed.map((alias) => alias.text)).toEqual(['老友'])

    await invoke('relation_alias_delete', { id: added.id })
    expect(await invoke('relation_aliases_list', { relationId: GROUP_RELATION })).toEqual([])
  })

  it('refuses an alias on the source of a one-way relation', async () => {
    const error = await rejectionOf(invoke('relation_alias_add', { relationId: 'r-linmo-hgs', text: '新名', side: 'source' }))
    expect(error.code).toBe('invalid')
  })

  it('refuses a duplicate alias on the same side', async () => {
    await invoke('relation_alias_add', { relationId: 'r-linmo-shenzhou', text: '舊識', side: 'source' })
    const error = await rejectionOf(invoke('relation_alias_add', { relationId: 'r-linmo-shenzhou', text: '舊識', side: 'source' }))
    expect(error.code).toBe('invalid')
  })

  it('refuses to rename a one-way source alias from the sample', async () => {
    const error = await rejectionOf(invoke('relation_alias_rename', { id: 'ra-1', text: '改' }))
    expect(error.code).toBe('invalid')
  })

  it('reports an unknown alias as notFound', async () => {
    const error = await rejectionOf(invoke('relation_alias_delete', { id: 'ra-missing' }))
    expect(error.code).toBe('notFound')
  })

  it('restore drops the group overlay and the aliases it added', async () => {
    await invoke('entry_relations_inherit', { entryId: 'e-hgs' })
    await invoke('relation_alias_add', { relationId: GROUP_RELATION, text: '舊友', side: 'target' })
    expect(await invoke('entry_relations_restore', { entryId: 'e-hgs' })).toBe(false)
    expect(await invoke('entry_relations_inherited', { entryId: 'e-hgs' })).toBe(false)
    expect(await invoke('relation_aliases_list', { relationId: GROUP_RELATION })).toEqual([])
    const error = await rejectionOf(invoke('relation_delete', { id: GROUP_RELATION }))
    expect(error.code).toBe('notFound')
  })

  it('restore also removes the project relations that touch the group entry', async () => {
    const world = buildSampleWorld('project')
    const local = createInvoke(HANDLERS, world, UNSUPPORTED)
    world.relations.push(ownRelation('r-own-test', 'e-hgs', 'e-linmo', false))
    await local('entry_relations_inherit', { entryId: 'e-hgs' })
    const before = (await local('entry_relations_restore_preview', { entryId: 'e-hgs' })) as number
    expect(before).toBeGreaterThan(0)
    await local('entry_relations_restore', { entryId: 'e-hgs' })
    const ids = ((await local('relations_for_entry', { entryId: 'e-hgs' })) as { id: string }[]).map((relation) => relation.id)
    expect(ids).not.toContain('r-own-test')
    expect(ids).toContain(GROUP_RELATION)
    expect(await local('entry_relations_restore_preview', { entryId: 'e-hgs' })).toBe(0)
  })

  it('refuses the alias switch from the end that holds no aliases of a one-way relation', async () => {
    const world = buildSampleWorld('project')
    const local = createInvoke(HANDLERS, world, UNSUPPORTED)
    world.relations.push(ownRelation('r-own-test', 'e-hgs', 'e-linmo', false))
    const error = await rejectionOf(local('relation_set_aliases_enabled', { entryId: 'e-hgs', relationId: 'r-own-test', enabled: false }))
    expect(error).toEqual({ code: 'invalid', message: ONE_WAY_SOURCE })
    const updated = (await local('relation_set_aliases_enabled', { entryId: 'e-linmo', relationId: 'r-own-test', enabled: false })) as { aliasesEnabled: boolean }
    expect(updated.aliasesEnabled).toBe(false)
  })

  it('keeps a group relation editable while its other end stays inherited', async () => {
    await invoke('entry_relations_inherit', { entryId: 'e-hgs' })
    await invoke('entry_relations_inherit', { entryId: 'e-customs' })
    await invoke('relation_delete', { id: GROUP_RELATION })
    await invoke('entry_relations_restore', { entryId: 'e-hgs' })
    const relations = (await invoke('relations_for_entry', { entryId: 'e-customs' })) as { id: string }[]
    expect(relations.map((relation) => relation.id)).not.toContain(GROUP_RELATION)
  })
})
