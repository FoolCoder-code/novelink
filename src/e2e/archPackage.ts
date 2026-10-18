/** The package fields the e2e tool setup needs. `sha256sum` comes from the repository database. */
export interface ArchPackage {
  name: string
  version: string
  filename: string
  sha256sum: string
}

const ARCH_HOST = 'https://archlinux.org'
const MIRROR = 'https://geo.mirror.pkgbuild.com'

function requireText(source: Record<string, unknown> | null | undefined, key: string): string {
  const value = source?.[key]
  if (typeof value !== 'string' || value === '') throw new Error(`arch package: missing ${key}`)
  return value
}

/** Reads the latest version and file name from the archlinux.org JSON API response. */
export function parseArchInfo(json: unknown): { name: string; version: string; filename: string } {
  const record = json as Record<string, unknown> | null
  return {
    name: requireText(record, 'pkgname'),
    version: `${requireText(record, 'pkgver')}-${requireText(record, 'pkgrel')}`,
    filename: requireText(record, 'filename'),
  }
}

/** Reads one package's `desc` file from a repository database. Keys are `%NAME%` style blocks. */
export function parseRepoDesc(text: string): ArchPackage {
  const fields = new Map<string, string>()
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.trim().split('\n')
    if (lines.length >= 2 && /^%[A-Z0-9]+%$/.test(lines[0])) fields.set(lines[0], lines[1])
  }
  const field = (key: string): string => {
    const value = fields.get(`%${key}%`)
    if (!value) throw new Error(`repo desc: missing ${key}`)
    return value
  }
  return {
    name: field('NAME'),
    version: field('VERSION'),
    filename: field('FILENAME'),
    sha256sum: field('SHA256SUM'),
  }
}

/** The path of a package's `desc` inside the repository database archive. */
export function repoDescPath(name: string, version: string): string {
  return `${name}-${version}/desc`
}

/** The JSON API URL of a package in one repository. */
export function archPackageInfoUrl(repo: string, arch: string, name: string): string {
  return `${ARCH_HOST}/packages/${repo}/${arch}/${name}/json/`
}

/** The repository database, which lists every package's sha256. */
export function archRepoDbUrl(repo: string, arch: string): string {
  return `${MIRROR}/${repo}/os/${arch}/${repo}.db`
}

/** The mirror URL of a package file. */
export function archPackageFileUrl(repo: string, arch: string, filename: string): string {
  return `${MIRROR}/${repo}/os/${arch}/${filename}`
}
