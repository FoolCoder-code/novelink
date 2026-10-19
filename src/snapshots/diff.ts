export type RowKind = 'same' | 'added' | 'removed' | 'modified'
export type PartKind = 'same' | 'added' | 'removed'

export interface CharPart {
  kind: PartKind
  text: string
}

export interface ParagraphRow {
  kind: RowKind
  oldIndex: number | null
  newIndex: number | null
  old: string | null
  new: string | null
  parts?: CharPart[]
}

export type Item = { type: 'row'; row: ParagraphRow } | { type: 'fold'; count: number; rows: ParagraphRow[] }

export interface Hunk {
  start: number
  end: number
  added: number
  removed: number
  modified: number
}

type Op = { type: 'eq'; a: number; b: number } | { type: 'del'; a: number } | { type: 'ins'; b: number }

// shortcut: Myers search stops at 1000 edits and the block falls back to a whole replace (time about (n+m)*1000, trace about 1000^2 ints), raise MAX_EDIT if fine-grained diffs of large rewrites matter
const MAX_EDIT = 1000
const SIMILAR = 0.4
const OPEN = ''
const CLOSE = ''

const MARKS: Record<RowKind, '+' | '−' | '~' | ''> = { added: '+', removed: '−', modified: '~', same: '' }

/** Splits text into units: a mention span (U+E000…U+E001) or one code point. */
export function tokenize(text: string): string[] {
  const out: string[] = []
  let noClose = false
  let i = 0
  while (i < text.length) {
    let end = i + (text.codePointAt(i)! > 0xffff ? 2 : 1)
    if (text[i] === OPEN && !noClose) {
      const close = text.indexOf(CLOSE, i + 1)
      if (close < 0) noClose = true
      else end = close + 1
    }
    out.push(text.slice(i, end))
    i = end
  }
  return out
}

function splitParagraphs(text: string): string[] {
  if (text === '') return []
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  return lines
}

function shiftOp(op: Op, p: number): Op {
  if (op.type === 'eq') return { type: 'eq', a: op.a + p, b: op.b + p }
  if (op.type === 'del') return { type: 'del', a: op.a + p }
  return { type: 'ins', b: op.b + p }
}

// Myers shortest edit script. Snapshots keep only the diagonals in play, so memory is about MAX_EDIT^2.
function editScript<T>(a: readonly T[], b: readonly T[]): Op[] | null {
  const n = a.length
  const m = b.length
  const off = MAX_EDIT + 1
  const v = new Int32Array(2 * MAX_EDIT + 3)
  const snaps: Int32Array[] = []
  for (let d = 0; d <= MAX_EDIT; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x++
        y++
      }
      v[off + k] = x
      if (x >= n && y >= m) return backtrack(snaps, d, n, m)
    }
    snaps.push(v.slice(off - d, off + d + 1))
  }
  return null
}

function backtrack(snaps: Int32Array[], found: number, n: number, m: number): Op[] {
  const ops: Op[] = []
  let x = n
  let y = m
  for (let d = found; d > 0; d--) {
    const prev = snaps[d - 1]
    const at = (k: number) => prev[k + d - 1]
    const k = x - y
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const prevX = at(prevK)
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      ops.push({ type: 'eq', a: x - 1, b: y - 1 })
      x--
      y--
    }
    if (x === prevX) {
      ops.push({ type: 'ins', b: y - 1 })
      y--
    } else {
      ops.push({ type: 'del', a: x - 1 })
      x--
    }
  }
  while (x > 0 && y > 0) {
    ops.push({ type: 'eq', a: x - 1, b: y - 1 })
    x--
    y--
  }
  return ops.reverse()
}

// Trims the common prefix and suffix, then runs Myers on the middle. Over the bound it degrades to a whole replace.
function alignOps<T>(a: readonly T[], b: readonly T[]): Op[] {
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const mid = editScript(a.slice(p, a.length - s), b.slice(p, b.length - s)) ?? [
    ...a.slice(p, a.length - s).map((_, i): Op => ({ type: 'del', a: i })),
    ...b.slice(p, b.length - s).map((_, i): Op => ({ type: 'ins', b: i })),
  ]
  const ops: Op[] = []
  for (let i = 0; i < p; i++) ops.push({ type: 'eq', a: i, b: i })
  for (const op of mid) ops.push(shiftOp(op, p))
  for (let i = s; i > 0; i--) ops.push({ type: 'eq', a: a.length - i, b: b.length - i })
  return ops
}

function compareTokens(a: string[], b: string[]): { parts: CharPart[]; ratio: number } {
  const parts: CharPart[] = []
  const push = (kind: PartKind, text: string) => {
    const last = parts[parts.length - 1]
    if (last && last.kind === kind) last.text += text
    else parts.push({ kind, text })
  }
  let dels: string[] = []
  let ins: string[] = []
  const flush = () => {
    dels.forEach((t) => push('removed', t))
    ins.forEach((t) => push('added', t))
    dels = []
    ins = []
  }
  let matched = 0
  for (const op of alignOps(a, b)) {
    if (op.type === 'eq') {
      flush()
      push('same', a[op.a])
      matched++
    } else if (op.type === 'del') dels.push(a[op.a])
    else ins.push(b[op.b])
  }
  flush()
  const total = a.length + b.length
  return { parts, ratio: total ? (2 * matched) / total : 0 }
}

/** Character-level diff; mention spans stay whole tokens. */
export function diffChars(old: string, neu: string): CharPart[] {
  return compareTokens(tokenize(old), tokenize(neu)).parts
}

/** Paragraph-level diff in display order. Adjacent removed/added runs pair up as `modified` when similar. */
export function diffParagraphs(older: string, newer: string): ParagraphRow[] {
  const a = splitParagraphs(older)
  const b = splitParagraphs(newer)
  const ids = new Map<string, number>()
  const hash = (s: string) => {
    if (!ids.has(s)) ids.set(s, ids.size)
    return ids.get(s)!
  }
  const rows: ParagraphRow[] = []
  let dels: number[] = []
  let ins: number[] = []
  const flush = () => {
    const count = Math.max(dels.length, ins.length)
    for (let i = 0; i < count; i++) {
      const oi = dels[i]
      const ni = ins[i]
      if (oi !== undefined && ni !== undefined) {
        const { parts, ratio } = compareTokens(tokenize(a[oi]), tokenize(b[ni]))
        if (ratio >= SIMILAR) {
          rows.push({ kind: 'modified', oldIndex: oi, newIndex: ni, old: a[oi], new: b[ni], parts })
          continue
        }
      }
      if (oi !== undefined) rows.push({ kind: 'removed', oldIndex: oi, newIndex: null, old: a[oi], new: null })
      if (ni !== undefined) rows.push({ kind: 'added', oldIndex: null, newIndex: ni, old: null, new: b[ni] })
    }
    dels = []
    ins = []
  }
  for (const op of alignOps(a.map(hash), b.map(hash))) {
    if (op.type === 'eq') {
      flush()
      rows.push({ kind: 'same', oldIndex: op.a, newIndex: op.b, old: a[op.a], new: b[op.b] })
    } else if (op.type === 'del') dels.push(op.a)
    else ins.push(op.b)
  }
  flush()
  return rows
}

/** Folds runs of more than 2 * context unchanged rows, keeping `context` rows next to each change. */
export function collapseUnchanged(rows: ParagraphRow[], context = 2): Item[] {
  const items: Item[] = []
  let i = 0
  while (i < rows.length) {
    if (rows[i].kind !== 'same') {
      items.push({ type: 'row', row: rows[i] })
      i++
      continue
    }
    let end = i
    while (end < rows.length && rows[end].kind === 'same') end++
    const run = rows.slice(i, end)
    const head = i === 0 ? 0 : context
    const tail = end === rows.length ? 0 : context
    if (run.length > 2 * context) {
      run.slice(0, head).forEach((row) => items.push({ type: 'row', row }))
      const folded = run.slice(head, run.length - tail)
      items.push({ type: 'fold', count: folded.length, rows: folded })
      run.slice(run.length - tail).forEach((row) => items.push({ type: 'row', row }))
    } else {
      run.forEach((row) => items.push({ type: 'row', row }))
    }
    i = end
  }
  return items
}

/** Contiguous changed row ranges; `start` and `end` are inclusive row indexes. */
export function hunks(rows: ParagraphRow[]): Hunk[] {
  const out: Hunk[] = []
  let cur: Hunk | null = null
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (row.kind === 'same') {
      cur = null
      continue
    }
    if (!cur) {
      cur = { start: i, end: i, added: 0, removed: 0, modified: 0 }
      out.push(cur)
    }
    cur.end = i
    cur[row.kind]++
  }
  return out
}

export function lineMark(row: ParagraphRow): '+' | '−' | '~' | '' {
  return MARKS[row.kind]
}
