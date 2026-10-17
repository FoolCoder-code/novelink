import type { DesignName } from './routes.ts'

export interface CompareRow {
  name: string
  hash: string
  design: DesignName | null
  /** `no-actual`: the screenshot was not captured. `no-design`: no board for this route. */
  status: 'compared' | 'no-actual' | 'no-design'
  score?: number
  meanAbs?: number
  sizeMismatch?: boolean
  sideFile?: string
  diffFile?: string
}

export interface ReportMeta {
  generatedAt: string
  lang: string
  theme: string
  unmapped: DesignName[]
}

/** Compared rows with the largest score first. Rows without a comparison go last, by name. */
export function sortWorstFirst(rows: CompareRow[]): CompareRow[] {
  return [...rows].sort((a, b) => {
    const aScored = a.status === 'compared'
    const bScored = b.status === 'compared'
    if (aScored !== bScored) return aScored ? -1 : 1
    if (aScored && bScored && a.score !== b.score) return (b.score ?? 0) - (a.score ?? 0)
    return a.name.localeCompare(b.name)
  })
}

function cell(row: CompareRow): string {
  if (row.status === 'no-actual') return 'not captured'
  if (row.status === 'no-design') return 'no design board'
  const size = row.sizeMismatch ? ' (size differs)' : ''
  return `${(row.score ?? 0).toFixed(2)}%${size}`
}

/** Markdown report with one row per route, worst first. */
export function renderReport(rows: CompareRow[], meta: ReportMeta): string {
  const lines = [
    '# Visual comparison',
    '',
    `Generated ${meta.generatedAt} · language ${meta.lang} · theme ${meta.theme}`,
    '',
    'Score = share of pixels that differ by more than 24 on any channel (lower is closer).',
    '',
    '| Route | Design | Score | Mean channel diff | Side by side | Heat map |',
    '| --- | --- | --- | --- | --- | --- |',
  ]
  for (const row of sortWorstFirst(rows)) {
    const mean = row.status === 'compared' ? `${(row.meanAbs ?? 0).toFixed(2)}%` : '-'
    const side = row.sideFile ? `[png](${row.sideFile})` : '-'
    const heat = row.diffFile ? `[png](${row.diffFile})` : '-'
    lines.push(`| ${row.name} | ${row.design ?? '-'} | ${cell(row)} | ${mean} | ${side} | ${heat} |`)
  }
  lines.push('')
  lines.push(
    meta.unmapped.length > 0
      ? `Designs with no route: ${meta.unmapped.join(', ')}.`
      : 'Every design board has a route.',
  )
  lines.push('')
  return lines.join('\n')
}
