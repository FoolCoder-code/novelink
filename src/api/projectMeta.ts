import { call } from './ipc'
import { recordSaved } from '@/stores/saveStamp'

export interface ProjectMeta {
  title: string
  author: string
  language: string
  publisher: string
  series: string
  identifier: string
  rights: string
  subjects: string[]
}

/** Each field is optional. Missing fields keep their stored value. */
export type ProjectMetaPatch = Partial<ProjectMeta>

export type ProjectMetaField = keyof ProjectMeta

/** Mirrors the limits in `src-tauri/src/db/project_meta.rs`. */
export const PROJECT_META_LIMITS = { text: 200, subjects: 50, subject: 60 } as const

/** Same shape as the Rust check: a 2-3 letter primary subtag, then 1-8 character subtags. */
export const LANGUAGE_PATTERN = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/

export const PROJECT_META_EMPTY: ProjectMeta = {
  title: '',
  author: '',
  language: '',
  publisher: '',
  series: '',
  identifier: '',
  rights: '',
  subjects: [],
}

export function getProjectMeta(): Promise<ProjectMeta> {
  return call<ProjectMeta>('project_meta_get')
}

export function setProjectMeta(patch: ProjectMetaPatch): Promise<ProjectMeta> {
  return recordSaved(call<ProjectMeta>('project_meta_set', { patch }))
}

const TEXT_FIELDS = ['title', 'author', 'publisher', 'series', 'identifier', 'rights'] as const

/** Counts code points, as the Rust side does with `chars()`. Values are trimmed first. */
export function projectMetaErrors(meta: ProjectMeta): Set<ProjectMetaField> {
  const errors = new Set<ProjectMetaField>()
  for (const field of TEXT_FIELDS) {
    if (codePoints(meta[field]) > PROJECT_META_LIMITS.text) errors.add(field)
  }
  const language = meta.language.trim()
  if (language !== '' && !LANGUAGE_PATTERN.test(language)) errors.add('language')
  const subjects = meta.subjects.map((item) => item.trim())
  const tooLong = subjects.some((item) => item === '' || codePoints(item) > PROJECT_META_LIMITS.subject)
  if (subjects.length > PROJECT_META_LIMITS.subjects || tooLong) errors.add('subjects')
  return errors
}

function codePoints(value: string): number {
  return [...value.trim()].length
}
