// Fetches the e2e tools into the git-ignored .e2e-tools/ folder. Safe to re-run; nothing outside that folder changes.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import {
  archPackageFileUrl,
  archPackageInfoUrl,
  archRepoDbUrl,
  parseArchInfo,
  parseRepoDesc,
  repoDescPath,
} from '../../src/e2e/archPackage.ts'
import { sha256Matches } from '../../src/e2e/sha256.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const TOOLS = join(ROOT, '.e2e-tools')
const ARCHIVES = join(TOOLS, 'archive')
const SYSROOT = join(TOOLS, 'root')
const CARGO_ROOT = join(TOOLS, 'cargo')

// webkitgtk-6.0 ships WebKitWebDriver; xorg-server-xvfb ships Xvfb and xvfb-run.
const PACKAGES = [
  { pkg: 'webkitgtk-6.0', repo: 'extra', members: ['usr/bin/WebKitWebDriver'] },
  { pkg: 'xorg-server-xvfb', repo: 'extra', members: ['usr/bin/Xvfb', 'usr/bin/xvfb-run'] },
]

async function getBytes(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'novelink-e2e-setup' }, redirect: 'follow' })
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

/** The package's sha256 from the official repository database, the same source pacman trusts. */
async function repoRecord(repo, name, version) {
  const db = join(ARCHIVES, `${repo}.db`)
  await writeFile(db, await getBytes(archRepoDbUrl(repo, 'x86_64')))
  const res = spawnSync('tar', ['-xzOf', db, repoDescPath(name, version)], { encoding: 'utf8' })
  if (res.status !== 0) throw new Error(`no ${name} ${version} in ${repo}.db`)
  return parseRepoDesc(res.stdout)
}

async function sha256Of(path) {
  return createHash('sha256').update(await readFile(path)).digest('hex')
}

/** Downloads the package file, verifies its digest, and only then keeps it. */
async function fetchVerified(info, repo) {
  const archive = join(ARCHIVES, info.filename)
  if (existsSync(archive)) {
    if (sha256Matches(info.sha256sum, await sha256Of(archive))) return archive
    await rm(archive, { force: true })
  }
  const url = archPackageFileUrl(repo, 'x86_64', info.filename)
  const bytes = await getBytes(url)
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (!sha256Matches(info.sha256sum, actual)) {
    throw new Error(`sha256 mismatch for ${info.filename}: expected ${info.sha256sum}, got ${actual}`)
  }
  const part = `${archive}.part`
  await writeFile(part, bytes)
  await rename(part, archive)
  return archive
}

function extract(archive, members) {
  const res = spawnSync('tar', ['--zstd', '-xf', archive, '-C', SYSROOT, ...members], { stdio: 'inherit' })
  if (res.status !== 0) throw new Error(`tar failed for ${archive}`)
}

/** Installs the packages and tauri-driver. Returns the paths and versions the runner needs. */
export async function ensureTools({ log = console.log } = {}) {
  await mkdir(ARCHIVES, { recursive: true })
  await mkdir(SYSROOT, { recursive: true })
  const versions = {}
  for (const spec of PACKAGES) {
    const marker = join(SYSROOT, `${spec.pkg}.pkgver`)
    const infoUrl = archPackageInfoUrl(spec.repo, 'x86_64', spec.pkg)
    const api = parseArchInfo(JSON.parse((await getBytes(infoUrl)).toString('utf8')))
    const record = await repoRecord(spec.repo, api.name, api.version)
    if (record.filename !== api.filename) throw new Error(`${spec.pkg}: API and repo database disagree`)
    const installed = existsSync(marker) && (await readFile(marker, 'utf8')) === api.version
    if (installed && spec.members.every((m) => existsSync(join(SYSROOT, m)))) {
      log(`skip ${spec.pkg} ${api.version} (installed)`)
    } else {
      const archive = await fetchVerified(record, spec.repo)
      extract(archive, spec.members)
      await writeFile(marker, api.version)
      log(`installed ${spec.pkg} ${api.version} from ${archPackageFileUrl(spec.repo, 'x86_64', record.filename)}`)
    }
    versions[spec.pkg] = api.version
  }

  const driver = join(CARGO_ROOT, 'bin', 'tauri-driver')
  if (!existsSync(driver)) {
    log('cargo install tauri-driver --locked')
    const res = spawnSync('cargo', ['install', 'tauri-driver', '--locked', '--root', CARGO_ROOT], { stdio: 'inherit' })
    if (res.status !== 0) throw new Error('cargo install tauri-driver failed')
  } else {
    log('skip tauri-driver (installed)')
  }
  const listed = spawnSync('cargo', ['install', '--list', '--root', CARGO_ROOT], { encoding: 'utf8' }).stdout
  const driverVersion = listed.match(/^tauri-driver (v\S+):/m)?.[1] ?? 'unknown'
  return {
    tauriDriver: driver,
    xvfbRun: join(SYSROOT, 'usr', 'bin', 'xvfb-run'),
    binDir: join(SYSROOT, 'usr', 'bin'),
    versions: { ...versions, 'tauri-driver': driverVersion },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { versions } = await ensureTools()
    console.log('tools:', JSON.stringify(versions))
  } catch (err) {
    console.error(`setup failed: ${err.message}`)
    process.exit(1)
  }
}
