import type { ProjectRecord } from '@/api/registry'

type Label = (zh: string, en: string) => string
export type ProjectStatus = 'missing' | 'open' | 'closed'

/** Missing wins over open. */
export function projectStatus(project: ProjectRecord, current: boolean): ProjectStatus {
  return project.missing ? 'missing' : current ? 'open' : 'closed'
}

export function statusText(status: ProjectStatus, label: Label): string {
  if (status === 'missing') return label('找不到', 'Missing')
  return status === 'open' ? label('使用中', 'In use') : label('未開啟', 'Not open')
}

function count(n: number | null): string {
  return n === null ? '—' : n.toLocaleString('en-US')
}

/** "38,210 字 · 13 條目"; a count the project cannot read yet shows as a dash. */
export function projectMeta(project: ProjectRecord, label: Label): string {
  const words = count(project.wordCount)
  const entries = count(project.entryCount)
  return label(`${words} 字 · ${entries} 條目`, `${words} words · ${entries} entries`)
}
