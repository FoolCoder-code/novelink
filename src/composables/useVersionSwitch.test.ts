import { describe, expect, it } from 'vitest'
import { targetPath, type TargetContext } from './useVersionSwitch'

const summaries: TargetContext['summaries'] = [
  { id: 'e-group', typeId: 'char', source: 'group' },
  { id: 'e-over', typeId: 'char', source: 'overridden' },
  { id: 'e-own', typeId: 'char', source: 'own' },
  { id: 'e-place', typeId: 'place', source: 'group' },
]

const groupTypes = new Set(['char', 'place'])

function toGroup(extra: Partial<TargetContext> = {}): TargetContext {
  return {
    mode: 'toGroup',
    summaries,
    isGroupType: (id) => groupTypes.has(id),
    ...extra,
  }
}

const toProject: TargetContext = {
  mode: 'toProject',
  summaries: [],
  isGroupType: () => false,
}

describe('targetPath from a project path to the group', () => {
  it('maps an entry that the group has to the group entry', () => {
    expect(targetPath('/db/char/e-group', toGroup())).toBe('/group/db/char/e-group')
  })

  it('maps an overridden entry to the group entry', () => {
    expect(targetPath('/db/char/e-over', toGroup())).toBe('/group/db/char/e-over')
  })

  it('maps an own entry to the whole group DB', () => {
    expect(targetPath('/db/char/e-own', toGroup())).toBe('/group/db')
  })

  it('maps an unknown entry to the whole group DB', () => {
    expect(targetPath('/db/char/missing', toGroup())).toBe('/group/db')
  })

  it('keeps the relations and appearances tabs for a group entry', () => {
    expect(targetPath('/db/char/e-group/relations', toGroup())).toBe('/group/db/char/e-group/relations')
    expect(targetPath('/db/char/e-over/appearances', toGroup())).toBe('/group/db/char/e-over/appearances')
  })

  it('falls back to the whole DB for an own entry tab', () => {
    expect(targetPath('/db/char/e-own/relations', toGroup())).toBe('/group/db')
  })

  it('falls back to the whole DB for an unknown tab or extra segments', () => {
    expect(targetPath('/db/char/e-group/other', toGroup())).toBe('/group/db')
    expect(targetPath('/db/char/e-group/relations/x', toGroup())).toBe('/group/db')
  })

  it('treats an entry as not in the group when its summary is for another type', () => {
    expect(targetPath('/db/place/e-place', toGroup())).toBe('/group/db/place/e-place')
    expect(targetPath('/db/place/e-group', toGroup())).toBe('/group/db')
  })

  it('treats every entry as not in the group when the summaries are not loaded', () => {
    expect(targetPath('/db/char/e-group', toGroup({ summaries: [] }))).toBe('/group/db')
  })

  it('maps a group type to the group type page', () => {
    expect(targetPath('/db/char', toGroup())).toBe('/group/db/char')
  })

  it('maps an own type to the whole group DB', () => {
    expect(targetPath('/db/own-type', toGroup())).toBe('/group/db')
  })

  it('maps the slots page of a group type and of an own type', () => {
    expect(targetPath('/db/char/slots', toGroup())).toBe('/group/db/char/slots')
    expect(targetPath('/db/own-type/slots', toGroup())).toBe('/group/db')
  })

  it('maps the DB root to the group DB', () => {
    expect(targetPath('/db', toGroup())).toBe('/group/db')
    expect(targetPath('/db/', toGroup())).toBe('/group/db')
  })

  it('maps the timeline to the group timeline', () => {
    expect(targetPath('/timeline', toGroup())).toBe('/group/timeline')
  })

  it('falls back to the group DB for unknown paths', () => {
    expect(targetPath('/graph', toGroup())).toBe('/group/db')
    expect(targetPath('/dbx/char', toGroup())).toBe('/group/db')
    expect(targetPath('/projects', toGroup())).toBe('/group/db')
  })
})

describe('targetPath from a group path to the project', () => {
  it('removes the group prefix for entry tabs', () => {
    expect(targetPath('/group/db/char/e-group/relations', toProject)).toBe('/db/char/e-group/relations')
  })

  it('removes the group prefix for types and slots', () => {
    expect(targetPath('/group/db/char', toProject)).toBe('/db/char')
    expect(targetPath('/group/db/char/slots', toProject)).toBe('/db/char/slots')
  })

  it('maps the group timeline to the project timeline', () => {
    expect(targetPath('/group/timeline', toProject)).toBe('/timeline')
  })

  it('maps the group DB root to the project DB', () => {
    expect(targetPath('/group/db', toProject)).toBe('/db')
  })

  it('falls back to the project DB for other paths', () => {
    expect(targetPath('/group/overview', toProject)).toBe('/db')
    expect(targetPath('/group/settings', toProject)).toBe('/db')
  })
})
