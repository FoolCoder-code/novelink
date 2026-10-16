import { call } from './ipc'

export type NodeKind = 'volume' | 'chapter' | 'scene'

export interface ManuscriptNode {
  id: string
  parentId: string | null
  kind: NodeKind
  title: string
  bodyJson: string | null
  wordCount: number
  sort: number
}

export function getManuscriptTree(): Promise<ManuscriptNode[]> {
  return call<ManuscriptNode[]>('manuscript_tree')
}

export function getManuscriptChildren(parentId: string | null): Promise<ManuscriptNode[]> {
  return call<ManuscriptNode[]>('manuscript_children', { parentId })
}

export function createManuscriptNode(
  parentId: string | null,
  kind: NodeKind,
  title: string,
): Promise<ManuscriptNode> {
  return call<ManuscriptNode>('manuscript_node_create', { parentId, kind, title })
}

export function renameManuscriptNode(id: string, title: string): Promise<void> {
  return call<void>('manuscript_node_rename', { id, title })
}

export function deleteManuscriptNode(id: string): Promise<void> {
  return call<void>('manuscript_node_delete', { id })
}

export function moveManuscriptNode(
  id: string,
  newParent: string | null,
  index: number,
): Promise<void> {
  return call<void>('manuscript_node_move', { id, newParent, index })
}
