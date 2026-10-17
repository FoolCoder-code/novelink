import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const OUT_DIR = join(REPO_ROOT, 'scripts/visual/out')

/** The main checkout, which holds the git-ignored `novelink-design/` folder even from a worktree. */
export function mainWorktreeRoot() {
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).trim()
    return dirname(common)
  } catch {
    return REPO_ROOT
  }
}

/** Design boards and fonts. `NOVELINK_DESIGN_DIR` overrides the search. */
export function designDir() {
  if (process.env.NOVELINK_DESIGN_DIR) return process.env.NOVELINK_DESIGN_DIR
  const candidates = [join(REPO_ROOT, 'novelink-design'), join(mainWorktreeRoot(), 'novelink-design')]
  const found = candidates.find((dir) => existsSync(join(dir, 'screenshots')))
  if (!found) throw new Error(`No novelink-design/screenshots folder found (tried ${candidates.join(', ')})`)
  return found
}

/** The headless shell from Playwright's cache: the newest version, unless CHROME_HEADLESS_SHELL is set. */
export function chromeBinary() {
  if (process.env.CHROME_HEADLESS_SHELL) return process.env.CHROME_HEADLESS_SHELL
  const cache = join(homedir(), '.cache/ms-playwright')
  const versions = existsSync(cache)
    ? readdirSync(cache)
        .filter((name) => /^chromium_headless_shell-\d+$/.test(name))
        .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    : []
  for (const version of versions) {
    const binary = join(cache, version, 'chrome-headless-shell-linux64', 'chrome-headless-shell')
    if (existsSync(binary)) return binary
  }
  throw new Error('No chrome-headless-shell found. Set CHROME_HEADLESS_SHELL to the binary.')
}
