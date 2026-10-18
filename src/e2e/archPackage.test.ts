import { describe, expect, it } from 'vitest'
import {
  archPackageFileUrl,
  archPackageInfoUrl,
  archRepoDbUrl,
  parseArchInfo,
  parseRepoDesc,
  repoDescPath,
} from './archPackage'

const INFO = {
  pkgname: 'xorg-server-xvfb',
  pkgver: '21.1.25',
  pkgrel: '2',
  filename: 'xorg-server-xvfb-21.1.25-2-x86_64.pkg.tar.zst',
}

const DESC = [
  '%FILENAME%',
  'xorg-server-xvfb-21.1.25-2-x86_64.pkg.tar.zst',
  '',
  '%NAME%',
  'xorg-server-xvfb',
  '',
  '%VERSION%',
  '21.1.25-2',
  '',
  '%SHA256SUM%',
  'c'.repeat(64),
  '',
].join('\n')

describe('parseArchInfo', () => {
  it('reads the name, full version and file name', () => {
    expect(parseArchInfo(INFO)).toEqual({
      name: 'xorg-server-xvfb',
      version: '21.1.25-2',
      filename: 'xorg-server-xvfb-21.1.25-2-x86_64.pkg.tar.zst',
    })
  })

  it('throws when the file name is missing', () => {
    expect(() => parseArchInfo({ ...INFO, filename: undefined })).toThrow(/filename/)
  })

  it('throws on a non-object response', () => {
    expect(() => parseArchInfo(null)).toThrow(/pkgname/)
  })
})

describe('parseRepoDesc', () => {
  it('reads the sha256 and the fields that match the API', () => {
    expect(parseRepoDesc(DESC)).toEqual({
      name: 'xorg-server-xvfb',
      version: '21.1.25-2',
      filename: 'xorg-server-xvfb-21.1.25-2-x86_64.pkg.tar.zst',
      sha256sum: 'c'.repeat(64),
    })
  })

  it('throws when the digest is missing', () => {
    expect(() => parseRepoDesc(DESC.replace('%SHA256SUM%', '%MD5SUM%'))).toThrow(/SHA256SUM/)
  })
})

describe('package URLs', () => {
  it('builds the JSON API, database, descriptor and file URLs', () => {
    expect(archPackageInfoUrl('extra', 'x86_64', 'webkitgtk-6.0')).toBe(
      'https://archlinux.org/packages/extra/x86_64/webkitgtk-6.0/json/',
    )
    expect(archRepoDbUrl('extra', 'x86_64')).toBe('https://geo.mirror.pkgbuild.com/extra/os/x86_64/extra.db')
    expect(repoDescPath('xorg-server-xvfb', '21.1.25-2')).toBe('xorg-server-xvfb-21.1.25-2/desc')
    expect(archPackageFileUrl('extra', 'x86_64', 'a-1-x86_64.pkg.tar.zst')).toBe(
      'https://geo.mirror.pkgbuild.com/extra/os/x86_64/a-1-x86_64.pkg.tar.zst',
    )
  })
})
