import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const fontsSheet = resolve(root, 'src/styles/fonts.css')

interface Face {
  family: string
  body: string
  sheet: string
}

// Follows @import lines so the Noto sliced sheets are included.
function readFaces(sheet: string): Face[] {
  const css = readFileSync(sheet, 'utf8')
  const imported = [...css.matchAll(/@import url\("([^"]+)"\);/g)].flatMap((m) =>
    readFaces(resolve(dirname(sheet), m[1])),
  )
  const own = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => ({
    family: /font-family:\s*["']([^"']+)["']/.exec(m[1])?.[1] ?? '',
    body: m[1],
    sheet,
  }))
  return [...imported, ...own]
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(css|ts|vue|html)$/.test(name) && !name.endsWith('fonts.test.ts') ? [path] : []
  })
}

const faces = readFaces(fontsSheet)

describe('bundled @font-face', () => {
  it.each(['Departure Mono', 'Noto Sans TC', 'Noto Serif TC'])('declares %s', (family) => {
    expect(faces.some((f) => f.family === family)).toBe(true)
  })

  it('uses font-display swap on every face', () => {
    for (const face of faces) expect(face.body).toMatch(/font-display:\s*swap/)
  })

  it('resolves every src url to a file that exists', () => {
    const missing = faces.flatMap((face) =>
      [...face.body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)]
        .map((m) => resolve(dirname(face.sheet), m[1]))
        .filter((path) => !existsSync(path)),
    )
    expect(missing).toEqual([])
  })
})

describe('no remote font loading', () => {
  it('keeps Google Fonts out of src and index.html', () => {
    const files = [...sourceFiles(resolve(root, 'src')), resolve(root, 'index.html')]
    const hits = files.filter((path) => /googleapis|gstatic/.test(readFileSync(path, 'utf8')))
    expect(hits).toEqual([])
  })
})

describe('font licenses', () => {
  it.each([
    'src/assets/fonts/DepartureMono-OFL.txt',
    'src/assets/fonts/noto-sans-tc/LICENSE',
    'src/assets/fonts/noto-serif-tc/LICENSE',
  ])('ships %s next to the fonts', (path) => {
    expect(existsSync(resolve(root, path))).toBe(true)
  })
})
