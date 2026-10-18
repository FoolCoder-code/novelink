import type { RelationAlias } from '@/api/timeline'
import type { SampleWorld } from './fixtures'
import type { Handler } from './handlers'
import {
  DUPLICATE_ALIAS,
  withAliasSwitch,
  NOT_INHERITED,
  PROJECT_ONLY,
  arg,
  invalid,
  isEditable,
  notFound,
  overlayOf,
  requireAliasSide,
  requireRelation,
} from './overlay'

/** Inheriting and restoring only exist in a project with an attached group, for a group entry. */
function requireGroupEntry(world: SampleWorld, id: string): void {
  if (world.scope !== 'project') throw invalid(PROJECT_ONLY)
  const entry = world.entries.find((candidate) => candidate.id === id)
  if (!entry || entry.source === 'own') throw notFound(`group entry ${id} not found in the sample world`)
}

export const entryRelationsInherit: Handler = (args, world) => {
  const id = arg<string>(args, 'entryId')
  requireGroupEntry(world, id)
  overlayOf(world).inherited.add(id)
  return true
}

/** Drops the overlay that touches the entry. A group relation stays editable while its other end is inherited. */
export const entryRelationsRestore: Handler = (args, world) => {
  const id = arg<string>(args, 'entryId')
  requireGroupEntry(world, id)
  const overlay = overlayOf(world)
  overlay.inherited.delete(id)
  for (const relation of world.relations) {
    const touches = relation.sourceEntryId === id || relation.targetEntryId === id
    if (!touches || relation.origin !== 'group' || isEditable(overlay, relation)) continue
    overlay.hiddenRelations.delete(relation.id)
    for (const alias of world.relationAliases.filter((candidate) => candidate.relationId === relation.id)) {
      overlay.hiddenAliases.delete(alias.id)
      overlay.aliasTexts.delete(alias.id)
    }
  }
  overlay.addedAliases = overlay.addedAliases.filter((alias) => {
    const relation = world.relations.find((candidate) => candidate.id === alias.relationId)
    return !relation || relation.origin !== 'group' || (relation.sourceEntryId !== id && relation.targetEntryId !== id)
  })
  return false
}

export const entryRelationsInherited: Handler = (args, world) => overlayOf(world).inherited.has(arg<string>(args, 'entryId'))

export const relationDelete: Handler = (args, world) => {
  const overlay = overlayOf(world)
  const relation = requireRelation(world, arg<string>(args, 'id'))
  if (!isEditable(overlay, relation)) throw notFound(`${NOT_INHERITED}: relation ${relation.id}`)
  overlay.hiddenRelations.add(relation.id)
}

function visibleAlias(world: SampleWorld, id: string): RelationAlias {
  const overlay = overlayOf(world)
  const alias = [...world.relationAliases, ...overlay.addedAliases].find((candidate) => candidate.id === id)
  if (!alias || overlay.hiddenAliases.has(id)) throw notFound(`relation alias ${id} not found in the sample world`)
  const relation = requireRelation(world, alias.relationId)
  requireAliasSide(overlay, relation, alias.side)
  return alias
}

/** A relation's switch as the mock keeps it. Own and group relations both store it in the overlay. */
export const relationSetAliasesEnabled: Handler = (args, world) => {
  const overlay = overlayOf(world)
  const relation = requireRelation(world, arg<string>(args, 'relationId'))
  if (!isEditable(overlay, relation)) throw notFound(`${NOT_INHERITED}: relation ${relation.id}`)
  overlay.aliasSwitches.set(relation.id, arg<boolean>(args, 'enabled'))
  return withAliasSwitch(overlay, relation)
}

export const relationAliasAdd: Handler = (args, world) => {
  const overlay = overlayOf(world)
  const relation = requireRelation(world, arg<string>(args, 'relationId'))
  const side = arg<'source' | 'target'>(args, 'side')
  const text = arg<string>(args, 'text')
  requireAliasSide(overlay, relation, side)
  const taken = [...world.relationAliases, ...overlay.addedAliases].some(
    (alias) => alias.relationId === relation.id && alias.side === side && alias.text === text && !overlay.hiddenAliases.has(alias.id),
  )
  if (taken) throw invalid(`${DUPLICATE_ALIAS}: 「${text}」`)
  overlay.aliasSeq += 1
  const alias: RelationAlias = { id: `ra-mock-${overlay.aliasSeq}`, relationId: relation.id, text, sort: 99, side }
  overlay.addedAliases.push(alias)
  return alias
}

export const relationAliasRename: Handler = (args, world) => {
  const overlay = overlayOf(world)
  const alias = visibleAlias(world, arg<string>(args, 'id'))
  const text = arg<string>(args, 'text')
  const added = overlay.addedAliases.findIndex((candidate) => candidate.id === alias.id)
  if (added >= 0) overlay.addedAliases[added] = { ...alias, text }
  else overlay.aliasTexts.set(alias.id, text)
  return { ...alias, text }
}

export const relationAliasDelete: Handler = (args, world) => {
  const overlay = overlayOf(world)
  const alias = visibleAlias(world, arg<string>(args, 'id'))
  if (overlay.addedAliases.some((candidate) => candidate.id === alias.id)) {
    overlay.addedAliases = overlay.addedAliases.filter((candidate) => candidate.id !== alias.id)
  } else {
    overlay.hiddenAliases.add(alias.id)
  }
}

