/** Barnes-Hut quadtree. Cells far enough away act as one point mass at their centre of mass. */

const MAX_DEPTH = 24

export interface Cell {
  x0: number
  y0: number
  size: number
  mass: number
  sumX: number
  sumY: number
  body: number
  kids: Cell[] | null
}

export interface Field {
  xs: Float64Array
  ys: Float64Array
}

export interface RepelOptions {
  /** Force constant. Each node is pushed with `strength / distance^2`. */
  strength: number
  /** Cells beyond this distance are ignored. */
  cutoff: number
  /** Opening angle. Smaller is more exact and slower. */
  theta: number
}

export function buildQuadtree(field: Field, count: number): Cell {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < count; i++) {
    minX = Math.min(minX, field.xs[i])
    minY = Math.min(minY, field.ys[i])
    maxX = Math.max(maxX, field.xs[i])
    maxY = Math.max(maxY, field.ys[i])
  }
  const size = Math.max(maxX - minX, maxY - minY, 1)
  const root = newCell(minX, minY, size)
  for (let i = 0; i < count; i++) insert(root, i, field, 0)
  return root
}

/** Adds the repulsion on body `i` from every cell into `out` (x at 2i, y at 2i + 1). */
export function accumulateRepulsion(root: Cell, i: number, field: Field, options: RepelOptions, out: Float64Array) {
  const x = field.xs[i]
  const y = field.ys[i]
  const cutoff2 = options.cutoff * options.cutoff
  const theta2 = options.theta * options.theta
  const stack: Cell[] = [root]
  while (stack.length > 0) {
    const cell = stack.pop()!
    if (cell.mass === 0 || (cell.kids === null && cell.body === i)) continue
    let dx = cell.sumX / cell.mass - x
    let dy = cell.sumY / cell.mass - y
    let d2 = dx * dx + dy * dy
    if (d2 > cutoff2) continue
    if (d2 < 1e-9) {
      dx = 1e-3
      dy = 0
      d2 = dx * dx
    }
    if (cell.kids === null || cell.size * cell.size < theta2 * d2) {
      const d = Math.sqrt(d2)
      const f = (options.strength * cell.mass) / d2
      out[2 * i] -= (dx / d) * f
      out[2 * i + 1] -= (dy / d) * f
    } else {
      for (const kid of cell.kids) stack.push(kid)
    }
  }
}

function newCell(x0: number, y0: number, size: number): Cell {
  return { x0, y0, size, mass: 0, sumX: 0, sumY: 0, body: -1, kids: null }
}

function insert(cell: Cell, i: number, field: Field, depth: number) {
  cell.mass += 1
  cell.sumX += field.xs[i]
  cell.sumY += field.ys[i]
  if (cell.mass === 1) {
    cell.body = i
    return
  }
  if (cell.kids === null) {
    if (depth >= MAX_DEPTH) return
    const half = cell.size / 2
    cell.kids = [
      newCell(cell.x0, cell.y0, half),
      newCell(cell.x0 + half, cell.y0, half),
      newCell(cell.x0, cell.y0 + half, half),
      newCell(cell.x0 + half, cell.y0 + half, half),
    ]
    const previous = cell.body
    cell.body = -1
    insert(childAt(cell, previous, field), previous, field, depth + 1)
  }
  insert(childAt(cell, i, field), i, field, depth + 1)
}

function childAt(cell: Cell, i: number, field: Field): Cell {
  const half = cell.size / 2
  const east = field.xs[i] >= cell.x0 + half ? 1 : 0
  const south = field.ys[i] >= cell.y0 + half ? 2 : 0
  return cell.kids![east + south]
}
