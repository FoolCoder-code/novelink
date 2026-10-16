import { call } from './ipc'

export interface Relation {
  id: string
  sourceEntryId: string
  targetEntryId: string
  kind: string
  createdAt: number
}

export interface RelationAlias {
  id: string
  relationId: string
  text: string
  sort: number
}

export type AliasKind = 'entry' | 'relation'

export interface AliasOption {
  id: string
  text: string
  kind: AliasKind
}

export async function listRelationsForEntry(entryId: string): Promise<Relation[]> {
  return call<Relation[]>('relations_for_entry', { entryId })
}

export async function createRelation(
  sourceEntryId: string,
  targetEntryId: string,
  kind: string,
): Promise<Relation> {
  return call<Relation>('relation_create', { sourceEntryId, targetEntryId, kind })
}

export async function updateRelationKind(id: string, kind: string): Promise<Relation> {
  return call<Relation>('relation_update_kind', { id, kind })
}

export async function deleteRelation(id: string): Promise<void> {
  return call<void>('relation_delete', { id })
}

export async function addRelationAlias(relationId: string, text: string): Promise<RelationAlias> {
  return call<RelationAlias>('relation_alias_add', { relationId, text })
}

export async function renameRelationAlias(id: string, text: string): Promise<RelationAlias> {
  return call<RelationAlias>('relation_alias_rename', { id, text })
}

export async function deleteRelationAlias(id: string): Promise<void> {
  return call<void>('relation_alias_delete', { id })
}

export async function listRelationAliases(relationId: string): Promise<RelationAlias[]> {
  return call<RelationAlias[]>('relation_aliases_list', { relationId })
}

export async function listAliasOptions(entryId: string): Promise<AliasOption[]> {
  return call<AliasOption[]>('alias_options', { entryId })
}
