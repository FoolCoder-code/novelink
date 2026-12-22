import { call } from './ipc'
import { recordSaved } from '@/stores/saveStamp'
import type { SnapshotSettings } from './snapshots'

export type NodeKind = 'volume' | 'chapter' | 'scene'

export interface ManuscriptNode {
  id: string
  parentId: string | null
  kind: NodeKind
  title: string
  bodyJson: string | null
  /** Without punctuation. */
  wordCount: number
  /** With punctuation. */
  wordCountAll: number
  sort: number
}

/** Rollup counts: `words` without punctuation, `all` with it. */
export interface WordCounts {
  words: number
  all: number
}

export interface MentionInput {
  entryId: string
  aliasId: string | null
  /** Character offset of the mention token start in the scene's plain text, 0-based. */
  position: number
}

export interface Appearance {
  entryId: string
  count: number
  name: string | null
  typeId: string | null
}

export interface FirstAppearance {
  sceneId: string
  /** Titles from the top ancestor down to the scene. */
  path: string[]
  /** Smallest mention position in that scene. */
  index: number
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
  wordCountAll: number,
  settings: SnapshotSettings = {},
): Promise<void> {
  return recordSaved(
    call<void>('manuscript_set_body', { sceneId, bodyJson, wordCount, wordCountAll, ...settings }),
  )
}

export function getManuscriptWordCount(id: string): Promise<WordCounts> {
  return call<WordCounts>('manuscript_word_count', { id })
}

export function getManuscriptBookWordCount(): Promise<WordCounts> {
  return call<WordCounts>('manuscript_book_word_count')
}

export function getManuscriptWordCounts(): Promise<Record<string, WordCounts>> {
  return call<Record<string, WordCounts>>('manuscript_word_counts')
}

/** When each scene last got a snapshot, in ms, by scene id. Scenes never snapshotted are absent. */
export function getManuscriptLastEdits(): Promise<Record<string, number>> {
  return call<Record<string, number>>('manuscript_last_edits')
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

export function getEntryFirstAppearance(entryId: string): Promise<FirstAppearance | null> {
  return call<FirstAppearance | null>('entry_first_appearance', { entryId })
}

export function getEntriesFirstAppearance(): Promise<Record<string, FirstAppearance>> {
  return call<Record<string, FirstAppearance>>('entries_first_appearance')
}
