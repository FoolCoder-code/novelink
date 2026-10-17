#!/usr/bin/env node
// Compares each captured route with its design board. Writes side-by-side and heat-map PNGs and out/report.md.
// Usage: node scripts/visual/compare.mjs [--out scripts/visual/out] [--threshold 24]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { decodePng, encodePng } from '../../src/dev/visual/png.ts'
import { diffImages, sideBySide } from '../../src/dev/visual/diff.ts'
import { ROUTES, unmappedDesigns } from '../../src/dev/visual/routes.ts'
import { renderReport, sortWorstFirst } from '../../src/dev/visual/report.ts'
import { OUT_DIR, designDir } from './paths.mjs'

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: OUT_DIR },
    threshold: { type: 'string', default: '24' },
  },
})

const outDir = values.out
const compareDir = join(outDir, 'compare')
mkdirSync(compareDir, { recursive: true })
const design = designDir()
const manifestPath = join(outDir, 'manifest.json')
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { lang: '?', theme: '?' }

const rows = ROUTES.map((route) => {
  const base = { name: route.name, hash: route.hash, design: route.design }
  if (route.design === null) return { ...base, status: 'no-design' }
  const actualPath = join(outDir, `${route.name}.png`)
  const designPath = join(design, 'screenshots', `${route.design}.png`)
  if (!existsSync(actualPath)) return { ...base, status: 'no-actual' }
  if (!existsSync(designPath)) return { ...base, status: 'no-design' }
  const diff = diffImages(
    decodePng(readFileSync(designPath)),
    decodePng(readFileSync(actualPath)),
    { threshold: Number(values.threshold) },
  )
  const sideFile = join(compareDir, `${route.name}.side.png`)
  const diffFile = join(compareDir, `${route.name}.diff.png`)
  writeFileSync(sideFile, encodePng(sideBySide(decodePng(readFileSync(designPath)), decodePng(readFileSync(actualPath)))))
  writeFileSync(diffFile, encodePng(diff.heat))
  return {
    ...base,
    status: 'compared',
    score: diff.score,
    meanAbs: diff.meanAbs,
    sizeMismatch: diff.sizeMismatch,
    sideFile: relative(outDir, sideFile),
    diffFile: relative(outDir, diffFile),
  }
})

const report = renderReport(rows, {
  generatedAt: new Date().toISOString(),
  lang: manifest.lang,
  theme: manifest.theme,
  unmapped: unmappedDesigns(),
})
writeFileSync(join(outDir, 'report.md'), report)

const worst = sortWorstFirst(rows).filter((row) => row.status === 'compared').slice(0, 10)
console.log(`Compared ${rows.filter((row) => row.status === 'compared').length} routes. Worst ${worst.length}:`)
for (const row of worst) console.log(`  ${row.score.toFixed(2)}%  ${row.name}  (${row.design})`)
console.log(`Report: ${join(outDir, 'report.md')}`)
