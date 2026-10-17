/** Design boards in `novelink-design/screenshots/<name>.png`. */
export const DESIGN_NAMES = [
  'Main',
  'Empty',
  'Focus',
  'Palette',
  'Entry',
  'EntryRel',
  'Slots',
  'EntryInherited',
  'Timeline',
  'TimelineCreate',
  'GroupTimeline',
  'Graph',
  'Projects',
  'NewProject',
  'Group',
  'GroupDB',
  'Settings',
  'GlobalSettings',
  'GroupSettings',
  'SettingsEditor',
  'SettingsWriting',
  'Overview',
] as const

export type DesignName = (typeof DESIGN_NAMES)[number]

export interface RouteMock {
  /** Load the sample world with no types and no entries. */
  empty?: boolean
  /** Press this key combo on the window once the page is up, e.g. `mod+k`. */
  key?: string
  /** Click the first button whose text contains this string once it exists. */
  clickText?: string
}

export interface Route {
  name: string
  kind: 'project' | 'group'
  /** Hash route the app reads, e.g. `/db/t-char/e-linmo`. */
  hash: string
  mock?: RouteMock
  design: DesignName | null
}

export interface UrlOptions {
  base: string
  theme: 'light' | 'dark'
  lang: 'zh' | 'zh+en' | 'en'
  fontBase?: string
}

/** Entity ids come from `src/dev/mock/fixtures.ts`. */
export const ROUTES: Route[] = [
  { name: 'overview', kind: 'project', hash: '/overview', design: 'Overview' },
  { name: 'group-overview', kind: 'group', hash: '/group/overview', design: 'Group' },
  { name: 'write-scene', kind: 'project', hash: '/write/sc-3-2', design: 'Main' },
  { name: 'write-palette', kind: 'project', hash: '/write/sc-3-2', mock: { key: 'mod+k' }, design: 'Palette' },
  { name: 'db-entry-profile', kind: 'project', hash: '/db/t-char/e-linmo', design: 'Entry' },
  { name: 'db-entry-relations', kind: 'project', hash: '/db/t-char/e-linmo/relations', design: 'EntryRel' },
  { name: 'db-entry-appearances', kind: 'project', hash: '/db/t-char/e-linmo/appearances', design: null },
  { name: 'db-entry-inherited', kind: 'project', hash: '/db/t-char/e-shenzhou', design: 'EntryInherited' },
  { name: 'db-slots', kind: 'project', hash: '/db/t-char/slots', design: 'Slots' },
  { name: 'db-empty', kind: 'project', hash: '/db', mock: { empty: true }, design: 'Empty' },
  { name: 'group-db-entry', kind: 'group', hash: '/group/db/t-char/e-linmo', design: 'GroupDB' },
  { name: 'timeline', kind: 'project', hash: '/timeline', design: 'Timeline' },
  { name: 'timeline-create', kind: 'project', hash: '/timeline', mock: { clickText: '新增事件' }, design: 'TimelineCreate' },
  { name: 'group-timeline', kind: 'group', hash: '/group/timeline', design: 'GroupTimeline' },
  { name: 'graph', kind: 'project', hash: '/graph', design: 'Graph' },
  { name: 'projects', kind: 'project', hash: '/projects', design: 'Projects' },
  { name: 'new-project', kind: 'project', hash: '/projects', mock: { clickText: '新增專案' }, design: 'NewProject' },
  { name: 'global-settings', kind: 'project', hash: '/settings/global', design: 'GlobalSettings' },
  { name: 'global-settings-appearance', kind: 'project', hash: '/settings/global?tab=appearance', design: null },
  { name: 'project-settings', kind: 'project', hash: '/settings/project', design: 'Settings' },
  { name: 'group-settings', kind: 'group', hash: '/group/settings', design: 'GroupSettings' },
]

/** Designs with no route yet: the app has no screen for them. */
export function unmappedDesigns(routes: Route[] = ROUTES): DesignName[] {
  const used = new Set(routes.map((route) => route.design))
  return DESIGN_NAMES.filter((name) => !used.has(name))
}

/** Returns one message per problem. An empty list means the table is sound. */
export function checkRoutes(routes: Route[] = ROUTES): string[] {
  const problems: string[] = []
  const names = new Set<string>()
  const designs = new Set<string>()
  for (const route of routes) {
    if (names.has(route.name)) problems.push(`duplicate route name ${route.name}`)
    names.add(route.name)
    if (!/^[a-z][a-z0-9-]*$/.test(route.name)) problems.push(`route name ${route.name} is not file-safe`)
    if (!route.hash.startsWith('/')) problems.push(`${route.name}: hash must start with /`)
    if (route.design !== null) {
      if (designs.has(route.design)) problems.push(`design ${route.design} mapped twice`)
      designs.add(route.design)
    }
    if (route.mock?.key && !/^(mod|shift|alt)(\+(mod|shift|alt))*\+[a-z0-9]$/.test(route.mock.key)) {
      problems.push(`${route.name}: key ${route.mock.key} is not a combo`)
    }
  }
  return problems
}

/** The page URL the headless browser opens. Mock switches go before the hash. */
export function routeUrl(route: Route, options: UrlOptions): string {
  const params = new URLSearchParams({ mock: '', theme: options.theme, lang: options.lang })
  if (route.kind === 'group') params.set('kind', 'group')
  if (route.mock?.empty) params.set('empty', '1')
  if (route.mock?.key) params.set('key', route.mock.key)
  if (route.mock?.clickText) params.set('clickText', route.mock.clickText)
  if (options.fontBase) params.set('fontBase', options.fontBase)
  const query = params.toString().replace(/=(?=&|$)/g, '')
  return `${options.base.replace(/\/$/, '')}/?${query}#${route.hash}`
}
