import { call } from './ipc'
import { recordSaved } from '@/stores/saveStamp'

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

export interface MentionInput {
  entryId: string
  aliasId: string | null
  position: number
}

export interface Appearance {
  entryId: string
  count: number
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
  return recordSaved(call<ManuscriptNode>('manuscript_node_create', { parentId, kind, title }))
}

export function renameManuscriptNode(id: string, title: string): Promise<void> {
  return recordSaved(call<void>('manuscript_node_rename', { id, title }))
}

export function deleteManuscriptNode(id: string): Promise<void> {
  return recordSaved(call<void>('manuscript_node_delete', { id }))
}

export function moveManuscriptNode(
  id: string,
  newParent: string | null,
  index: number,
): Promise<void> {
  return recordSaved(call<void>('manuscript_node_move', { id, newParent, index }))
}

export function setManuscriptBody(
  sceneId: string,
  bodyJson: string | null,
  wordCount: number,
): Promise<void> {
  return recordSaved(call<void>('manuscript_set_body', { sceneId, bodyJson, wordCount }))
}

export function getManuscriptWordCount(id: string): Promise<number> {
  return call<number>('manuscript_word_count', { id })
}

export function getManuscriptBookWordCount(): Promise<number> {
  return call<number>('manuscript_book_word_count')
}

export function getManuscriptWordCounts(): Promise<Record<string, number>> {
  return call<Record<string, number>>('manuscript_word_counts')
}

export function replaceMentions(sceneId: string, mentions: MentionInput[]): Promise<void> {
  return recordSaved(call<void>('mentions_replace', { sceneId, mentions }))
}

export function getSceneAppearances(sceneId: string): Promise<Appearance[]> {
  return call<Appearance[]>('scene_appearances', { sceneId })
}

export function getScenesMentioning(entryId: string): Promise<string[]> {
  return call<string[]>('scenes_mentioning', { entryId })
}
