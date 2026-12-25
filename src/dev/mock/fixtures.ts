import type {
  AliasOption,
  DerivedAlias,
  EffectiveEvent,
  EventDate,
  Lane,
  Precision,
  Relation,
  RelationAlias,
} from '@/api/timeline'
import type { EffectiveRuleset } from '@/api/calendar'
import type { EntrySummary } from '@/api/summary'
import type { GraphPosition, GraphSettings } from '@/api/graph'
import { GRAPH_SETTINGS_DEFAULTS } from '@/api/graph'
import type { ManuscriptNode } from '@/api/manuscript'
import type { ProjectRecord, GroupRecord } from '@/api/registry'
import type { SessionInfo } from '@/api/session'
import type {
  EffectiveAlias,
  EffectiveEntry,
  EffectiveType,
  EffectiveValue,
  EntrySource,
  Slot,
  SlotKind,
  ValueSource,
} from '@/api/world'
import { encodeBody } from '@/utils/manuscriptText'
import { countText } from '@/write/wordCount'

export type WorldScope = 'project' | 'group'

/** Every table the mock answers from. Built once per page load and never written to. */
/** An event entry: the `when` range, plus its lane, and the values of the people, place and summary fields an author added. */
export interface EventEntry {
  id: string
  name: string
  laneId: string | null
  when: { start: EventDate | null; end: EventDate | null; precision: Precision | null; rulesetId: string | null }
  participants: string[]
  place: string | null
  description: string | null
  source: 'own' | 'group'
  /** Project overrides of a group event, by field name. Absent for own events. */
  overrides?: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

export interface SampleWorld {
  scope: WorldScope
  session: SessionInfo
  types: EffectiveType[]
  slotsByType: Record<string, Slot[]>
  entries: EffectiveEntry[]
  summaries: EntrySummary[]
  valuesByEntry: Record<string, EffectiveValue[]>
  aliasesByEntry: Record<string, EffectiveAlias[]>
  overridesByEntry: Record<string, string[]>
  relations: Relation[]
  relationAliases: RelationAlias[]
  relationKinds: string[]
  derivedAliases: Record<string, DerivedAlias[]>
  aliasOptions: Record<string, AliasOption[]>
  lanes: Lane[]
  /** Events as the backend stores them: entries of the event type. */
  eventEntries: EventEntry[]
  /** Read model of `eventEntries`. `viewOf` fills it. The sample world leaves it empty. */
  events: EffectiveEvent[]
  manuscript: ManuscriptNode[]
  mentionsByScene: Record<string, { entryId: string; count: number; index: number }[]>
  rulesets: EffectiveRuleset[]
  graphPositions: GraphPosition[]
  graphSettings: GraphSettings
  projects: ProjectRecord[]
  groups: GroupRecord[]
  settings: Record<string, string>
}

const NOW = Date.parse('2026-10-18T09:12:00Z')
const GROUP_FOLDER = '/home/author/Novels/灰港宇宙'
const PROJECT_FOLDER = '/home/author/Novels/灰港之夜'

const TYPE_SEED: { id: string; name: string; color: string; shape: string; source: 'own' | 'group' }[] = [
  { id: 't-char', name: '角色', color: 'entity-character', shape: 'circle', source: 'own' },
  { id: 't-place', name: '地點', color: 'entity-location', shape: 'diamond', source: 'group' },
  { id: 't-item', name: '物品', color: 'entity-item', shape: 'triangle', source: 'group' },
  { id: 't-faction', name: '勢力', color: 'entity-faction', shape: 'hexagon', source: 'group' },
  { id: 't-event', name: '事件', color: 'entity-event', shape: 'rounded-square', source: 'group' },
]

const CHARACTER_SLOTS: Omit<Slot, 'typeId' | 'sort'>[] = [
  slotSeed('s-full', '全名', 'TEXT', true, true, null),
  slotSeed('s-age', '年齡', 'NUMBER', false, true, '{"integer":true,"min":0,"max":null,"unit":"歲"}'),
  slotSeed(
    's-status',
    '狀態',
    'SELECT',
    false,
    true,
    '{"choices":[{"id":"alive","label":"存活"},{"id":"dead","label":"死亡"},{"id":"missing","label":"失蹤"}]}',
  ),
  slotSeed('s-faction', '所屬勢力', 'RELATION', false, true, '{"targetTypeId":"t-faction","multiple":false}'),
  slotSeed(
    's-traits',
    '特質',
    'MULTI_SELECT',
    false,
    false,
    '{"choices":[{"id":"quiet","label":"沉默"},{"id":"careful","label":"謹慎"},{"id":"lefty","label":"左撇子"},{"id":"proud","label":"好強"},{"id":"kind","label":"熱心"},{"id":"stubborn","label":"固執"}]}',
  ),
  slotSeed('s-tags', '標籤', 'TAGS', false, false, null),
  slotSeed('s-summary', '簡介', 'LONG_TEXT', false, false, null),
  slotSeed(
    's-life',
    '經歷',
    'LIST',
    false,
    false,
    '{"itemFields":[{"id":"date","name":"日期","kind":"DATE","options":{}},{"id":"text","name":"文字","kind":"TEXT","options":{}}]}',
  ),
  slotSeed(
    's-inventory',
    '隨身物品',
    'TABLE',
    false,
    false,
    '{"columns":[{"id":"item","name":"物品","kind":"TEXT","options":{}},{"id":"qty","name":"數量","kind":"NUMBER","options":{"integer":true,"min":0,"max":null,"unit":null}},{"id":"state","name":"狀態","kind":"SELECT","options":{"choices":[{"id":"held","label":"持有"},{"id":"lost","label":"遺失"},{"id":"given","label":"交付"}]}}],"defaultView":"table"}',
  ),
  slotSeed('s-portrait', '肖像', 'IMAGE', false, false, '{"multiple":false}'),
]

const OTHER_SLOTS: Record<string, Omit<Slot, 'typeId' | 'sort'>[]> = {
  't-place': [
    slotSeed('s-loc-desc', '簡介', 'LONG_TEXT', false, false, null),
    slotSeed(
      's-loc-district',
      '區域',
      'SELECT',
      false,
      true,
      '{"choices":[{"id":"dock","label":"碼頭"},{"id":"old","label":"舊城"},{"id":"hill","label":"山腰"}]}',
    ),
  ],
  't-item': [slotSeed('s-item-desc', '簡介', 'LONG_TEXT', false, false, null)],
  't-faction': [
    slotSeed('s-fac-desc', '簡介', 'LONG_TEXT', false, false, null),
    slotSeed(
      's-fac-type',
      '性質',
      'SELECT',
      false,
      true,
      '{"choices":[{"id":"merchant","label":"商會"},{"id":"guild","label":"公會"},{"id":"state","label":"官署"}]}',
    ),
  ],
  // The event type: its time, the one system slot, then fields an author added.
  't-event': [
    { ...slotSeed('s-ev-when', '時間', 'DATE_RANGE', false, false, null), systemKey: 'when', system: true },
    slotSeed('s-ev-people', '參與者', 'RELATION', false, false, '{"targetTypeId":null,"multiple":true}'),
    slotSeed('s-ev-place', '地點', 'RELATION', false, false, '{"targetTypeId":null,"multiple":false}'),
    slotSeed('s-ev-desc', '簡介', 'LONG_TEXT', false, false, null),
  ],
}

/** An event entry's values, read from the event itself, so the entry page shows what the timeline last saved. */
export function eventValues(event: EventEntry, scope: WorldScope): EffectiveValue[] {
  const source: ValueSource = scope === 'group' || event.source === 'own' ? 'own' : 'group'
  const rows: [string, unknown][] = [
    ['s-ev-when', event.when],
    ['s-ev-people', event.participants],
    ['s-ev-place', event.place],
    ['s-ev-desc', event.description],
  ]
  return rows.filter(([, value]) => value !== null).map(([slotId, value]) => ({ slotId, valueJson: JSON.stringify(value), source }))
}

function slotSeed(
  id: string,
  name: string,
  kind: SlotKind,
  required: boolean,
  showInList: boolean,
  optionsJson: string | null,
): Omit<Slot, 'typeId' | 'sort'> {
  return { id, name, kind, required, showInList, optionsJson, systemKey: null, system: false }
}

function slotsFor(typeId: string, seeds: Omit<Slot, 'typeId' | 'sort'>[], origin: Slot['origin']): Slot[] {
  return seeds.map((seed, sort) => ({ ...seed, typeId, sort, origin }))
}

interface EntrySeed {
  id: string
  typeId: string
  name: string
  handle: string
  source: EntrySource
}

const ENTRY_SEEDS: EntrySeed[] = [
  { id: 'e-linmo', typeId: 't-char', name: '林默', handle: 'linmo', source: 'own' },
  { id: 'e-shenzhou', typeId: 't-char', name: '沈舟', handle: 'shenzhou', source: 'overridden' },
  { id: 'e-suhe', typeId: 't-char', name: '蘇禾', handle: 'suhe', source: 'own' },
  { id: 'e-laozhong', typeId: 't-char', name: '老鐘', handle: 'laozhong', source: 'own' },
  { id: 'e-guan', typeId: 't-char', name: '顧岸', handle: 'guan', source: 'own' },
  { id: 'e-achao', typeId: 't-char', name: '阿潮', handle: 'achao', source: 'own' },
  { id: 'e-harbor', typeId: 't-place', name: '灰港', handle: 'harbor', source: 'own' },
  { id: 'e-lighthouse', typeId: 't-place', name: '舊燈塔', handle: 'lighthouse', source: 'own' },
  { id: 'e-tidestone', typeId: 't-item', name: '潮汐石', handle: 'tidestone', source: 'own' },
  { id: 'e-hgs', typeId: 't-faction', name: '灰港商會', handle: 'hgs', source: 'group' },
  { id: 'e-boatguild', typeId: 't-faction', name: '船工公會', handle: 'boatguild', source: 'group' },
  { id: 'e-customs', typeId: 't-faction', name: '海關署', handle: 'customs', source: 'group' },
  { id: 'e-siege', typeId: 't-event', name: '圍城', handle: 'siege', source: 'own' },
]

/** Values for the character slots that are set. Unset slots have no row, as in Rust. */
const CHARACTER_VALUES: Record<string, [string, string, ValueSource][]> = {
  'e-linmo': [
    ['s-full', '"林默"', 'own'],
    ['s-age', '26', 'own'],
    ['s-status', '"alive"', 'own'],
    ['s-faction', '"e-hgs"', 'override'],
    ['s-traits', '["quiet","careful"]', 'own'],
    ['s-tags', '["主角","信差","外地人"]', 'own'],
    ['s-summary', '"外地來的信差，替灰港商會跑夜班貨運。左肩有舊傷，不肯談起來歷。"', 'own'],
    [
      's-life',
      '[{"date":{"year":416,"month":11,"day":2},"text":"離開故鄉，搭夜船抵達灰港"},{"date":{"year":416,"month":12,"day":1},"text":"受雇於灰港商會，開始跑夜班"},{"date":{"year":417,"month":2,"day":28},"text":"從舊燈塔取得潮汐石"}]',
      'own',
    ],
    [
      's-inventory',
      '[{"item":"潮汐石","qty":1,"state":"held"},{"item":"船用油燈","qty":2,"state":"lost"}]',
      'own',
    ],
    ['s-portrait', 'null', 'own'],
  ],
  'e-shenzhou': [
    ['s-full', '"沈舟"', 'group'],
    ['s-age', '41', 'override'],
    ['s-status', '"alive"', 'override'],
    ['s-faction', '"e-boatguild"', 'override'],
    ['s-traits', '["careful"]', 'group'],
    ['s-tags', '["船工"]', 'group'],
  ],
  'e-suhe': [
    ['s-full', '"蘇禾"', 'own'],
    ['s-age', '33', 'own'],
    ['s-status', '"alive"', 'own'],
    ['s-faction', '"e-customs"', 'own'],
    [
      's-summary',
      `"海關的登記簿上，一行墨跡最深的紀錄是 e:e-linmo 的入港時間。她查到他替 e:e-hgs 跑夜班，持有的信物是 a:e-linmo:ra-1，卻始終沒有寫進報告。"`,
      'own',
    ],
  ],
  'e-laozhong': [
    ['s-full', '"老鐘"', 'own'],
    ['s-age', '68', 'own'],
    ['s-status', '"missing"', 'own'],
  ],
  'e-guan': [
    ['s-full', '"顧岸"', 'own'],
    ['s-age', '52', 'own'],
    ['s-status', '"alive"', 'own'],
    ['s-faction', '"e-hgs"', 'own'],
  ],
  'e-achao': [
    ['s-full', '"阿潮"', 'own'],
    ['s-age', '17', 'own'],
    ['s-status', '"alive"', 'own'],
  ],
}

const OTHER_VALUES: Record<string, [string, string][]> = {
  'e-harbor': [
    ['s-loc-desc', '"潮間帶旁的漁港，夜裡只剩燈塔與貨船的燈火。"'],
    ['s-loc-district', '"dock"'],
  ],
  'e-lighthouse': [
    ['s-loc-desc', '"停用多年的燈塔，塔頂仍留著一盞不滅的油燈。"'],
    ['s-loc-district', '"old"'],
  ],
  'e-tidestone': [['s-item-desc', '"能隨潮汐升溫的灰色石頭。"']],
  'e-hgs': [
    ['s-fac-desc', '"經營碼頭與夜班貨運的商會。"'],
    ['s-fac-type', '"merchant"'],
  ],
  'e-boatguild': [
    ['s-fac-desc', '"替港口載運人與貨的船工行會。"'],
    ['s-fac-type', '"guild"'],
  ],
  'e-customs': [
    ['s-fac-desc', '"負責查驗進港貨物的官署。"'],
    ['s-fac-type', '"state"'],
  ],
  'e-siege': [['s-ev-desc', '"灰港被封鎖的十二天。"']],
}

function entryFromSeed(seed: EntrySeed, scope: WorldScope): EffectiveEntry {
  return {
    id: seed.id,
    typeId: seed.typeId,
    handle: seed.handle,
    name: seed.name,
    handleSync: seed.id === 'e-linmo',
    source: scope === 'group' ? 'own' : seed.source,
    createdAt: NOW - 86_400_000 * 30,
    updatedAt: NOW - 3_600_000,
  }
}

function valuesFor(entryId: string, typeId: string, scope: WorldScope): EffectiveValue[] {
  const rows = typeId === 't-char' ? CHARACTER_VALUES[entryId] ?? [] : (OTHER_VALUES[entryId] ?? []).map(([slotId, valueJson]) => [slotId, valueJson, 'own'] as [string, string, ValueSource])
  return rows.map(([slotId, valueJson, source]) => ({
    slotId,
    valueJson,
    source: scope === 'group' ? 'own' : source,
  }))
}

const MANUSCRIPT_TEXT: Record<string, string> = {
  'sc-1-1': '雨從黃昏開始下，像是港口忘了關上的水龍頭。\n林默把領子豎起來，走進灰港最窄的那條巷子。',
  'sc-3-1': '鐵軌在雨裡發亮，一節空車廂停在月台盡頭。\n沈舟從車廂後頭探出頭，什麼也沒說，只是揮了揮手。',
  'sc-3-2':
    '雨從黃昏開始下，像是港口忘了關上的水龍頭。\n林默把外套拉到下巴，沿著碼頭的鐵軌，往灰港商會的倉庫走。潮汐石貼著他的胸口，帶著一點不屬於夜晚的溫度。他告訴自己，只要在天亮前把它交給沈舟，這件事就算結束。\n倉庫外的牌子寫著 Dock 7，油漆被雨沖成一道一道的淚痕。門半開著，裡面沒有燈，只有水聲，和一種很輕、很規律的敲擊，像有人在用指節數著什麼。\n他停在門口，數到第七下的時候，敲擊聲停了。',
  'sc-3-3': '潮聲從防波堤的另一頭傳過來，一下，又一下。\n沈舟的腳步聲停在倉庫外，隔著門，他問了一句：「你還好嗎？」',
  'sc-6-1': '海關的燈在霧裡亮了一整夜。\n蘇禾把登記簿攤開，指尖停在一行被墨水塗黑的字上。',
}

const NAME_PATTERN_SOURCE = ['林默', '沈舟', '灰港商會', '潮汐石', '灰港', '舊燈塔', '海關署']

function manuscriptNodes(): ManuscriptNode[] {
  const scene = (id: string, parentId: string, sort: number, title: string): ManuscriptNode => {
    const text = MANUSCRIPT_TEXT[id] ?? ''
    return {
      id,
      parentId,
      kind: 'scene',
      title,
      bodyJson: text === '' ? null : encodeBody(text),
      wordCount: countText(text).withoutPunct,
      wordCountAll: countText(text).withPunct,
      sort,
    }
  }
  const container = (id: string, parentId: string | null, kind: 'volume' | 'chapter', sort: number, title: string): ManuscriptNode => ({
    id,
    parentId,
    kind,
    title,
    bodyJson: null,
    wordCount: 0,
    wordCountAll: 0,
    sort,
  })
  return [
    container('vol-1', null, 'volume', 0, '第一卷　灰港'),
    container('ch-1', 'vol-1', 'chapter', 0, '第 1 章　灰港之夜'),
    scene('sc-1-1', 'ch-1', 0, '場景 1.1　雨夜'),
    container('ch-2', 'vol-1', 'chapter', 1, '第 2 章　商會'),
    container('ch-3', 'vol-1', 'chapter', 2, '第 3 章　碼頭'),
    scene('sc-3-1', 'ch-3', 0, '場景 3.1　鐵軌'),
    scene('sc-3-2', 'ch-3', 1, '場景 3.2　倉庫'),
    scene('sc-3-3', 'ch-3', 2, '場景 3.3　潮聲'),
    container('ch-4', 'vol-1', 'chapter', 3, '第 4 章　海關'),
    container('ch-5', 'vol-1', 'chapter', 4, '第 5 章　燈塔'),
    container('vol-2', null, 'volume', 1, '第二卷　潮汐'),
    container('ch-6', 'vol-2', 'chapter', 0, '第 6 章　潮聲'),
    scene('sc-6-1', 'ch-6', 0, '場景 6.1　登記簿'),
  ]
}

/** Scene ids in reading order, depth-first. */
export function sceneOrder(nodes: ManuscriptNode[]): string[] {
  const children = (parentId: string | null) =>
    nodes.filter((node) => node.parentId === parentId).sort((a, b) => a.sort - b.sort)
  const out: string[] = []
  const walk = (parentId: string | null) => {
    for (const node of children(parentId)) {
      if (node.kind === 'scene') out.push(node.id)
      else walk(node.id)
    }
  }
  walk(null)
  return out
}

function mentionsFor(nodes: ManuscriptNode[]): SampleWorld['mentionsByScene'] {
  const entryIdByName = new Map(ENTRY_SEEDS.map((seed) => [seed.name, seed.id]))
  const pattern = new RegExp(
    [...NAME_PATTERN_SOURCE].sort((a, b) => b.length - a.length).join('|'),
    'g',
  )
  const out: SampleWorld['mentionsByScene'] = {}
  for (const node of nodes) {
    if (node.kind !== 'scene') continue
    const text = MANUSCRIPT_TEXT[node.id] ?? ''
    const found = new Map<string, { count: number; index: number }>()
    for (const match of text.matchAll(pattern)) {
      const entryId = entryIdByName.get(match[0])
      if (!entryId) continue
      const hit = found.get(entryId)
      if (hit) hit.count++
      else found.set(entryId, { count: 1, index: match.index ?? 0 })
    }
    out[node.id] = [...found].map(([entryId, hit]) => ({ entryId, ...hit }))
  }
  return out
}

function lanesFor(scope: WorldScope): Lane[] {
  const lanes: Lane[] = [
    { rulesetId: 'gregorian', id: 'ln-main', name: '主線', sort: 0, shape: 'circle', color: null, origin: 'own' },
    { rulesetId: 'gregorian', id: 'ln-tide', name: '潮汐', sort: 1, shape: 'circle', color: null, origin: 'own' },
    { rulesetId: 'gregorian', id: 'ln-group', name: '群組共用', sort: 2, shape: 'circle', color: null, origin: 'group' },
  ]
  return scope === 'group' ? lanes.map((lane) => ({ ...lane, origin: 'own' })) : lanes
}

function eventEntriesFor(scope: WorldScope): EventEntry[] {
  const base = (
    id: string,
    name: string,
    laneId: string | null,
    start: EventDate | null,
    extra: Partial<EventEntry> = {},
  ): EventEntry => ({
    id,
    name,
    laneId,
    when: { start, end: null, precision: start ? 'day' : null, rulesetId: null },
    participants: [],
    place: null,
    description: null,
    source: 'own',
    createdAt: NOW - 86_400_000,
    updatedAt: NOW - 3_600_000,
    ...extra,
  })
  const day = (year: number, month: number, d: number): EventDate => ({ year, month, day: d, hour: null })
  const span = (start: EventDate, end: EventDate): Partial<EventEntry> => ({ when: { start, end, precision: 'day', rulesetId: null } })
  const warehouseDay = { year: 417, month: 3, day: 14, hour: null }
  const warehouseHour = { year: 417, month: 3, day: 14, hour: 23 }
  return [
    base('ev-siege', '圍城開始', 'ln-main', { year: 417, month: 1, day: 5, hour: null }, {
      when: {
        start: { year: 417, month: 1, day: 5, hour: null },
        end: { year: 417, month: 3, day: 2, hour: null },
        precision: 'day',
        rulesetId: null,
      },
      place: 'e-harbor',
      participants: ['e-hgs', 'e-customs'],
    }),
    base('ev-stone', '潮汐石現世', 'ln-main', { year: 417, month: 2, day: 11, hour: null }, {
      when: {
        start: { year: 417, month: 2, day: 11, hour: null },
        end: { year: 417, month: 2, day: 19, hour: null },
        precision: 'day',
        rulesetId: null,
      },
      place: 'e-harbor',
      participants: ['e-tidestone', 'e-linmo'],
    }),
    base('ev-warehouse', '倉庫之夜', 'ln-main', scope === 'group' ? warehouseHour : warehouseDay, {
      when: {
        start: scope === 'group' ? warehouseHour : warehouseDay,
        end: null,
        precision: scope === 'group' ? 'hour' : 'day',
        rulesetId: null,
      },
      place: 'e-harbor',
      participants: ['e-linmo', 'e-shenzhou'],
      description: '林默在倉庫門口聽見七下敲擊，潮汐石的溫度第一次升高。',
      source: scope === 'group' ? 'own' : 'group',
      overrides:
        scope === 'group'
          ? undefined
          : { start: warehouseHour, end: null, precision: 'hour' },
    }),
    base('ev-arrive', '抵達灰港', 'ln-tide', day(416, 11, 2), {
      ...span(day(416, 11, 2), day(416, 11, 20)),
      participants: ['e-linmo'],
    }),
    base('ev-hire', '受雇商會', 'ln-tide', day(416, 12, 1), {
      ...span(day(416, 12, 1), day(416, 12, 15)),
      participants: ['e-linmo', 'e-hgs'],
    }),
    base('ev-clash', '與海關署衝突', 'ln-main', day(417, 3, 2), {
      ...span(day(417, 3, 2), day(417, 3, 5)),
      participants: ['e-customs', 'e-hgs'],
    }),
    base('ev-tariff', '關稅調整', 'ln-main', day(417, 2, 28), {
      ...span(day(417, 2, 28), day(417, 3, 10)),
      participants: ['e-customs'],
      source: scope === 'group' ? 'own' : 'group',
    }),
    base('ev-guild', '加入公會', 'ln-group', day(417, 1, 20), {
      ...span(day(417, 1, 20), day(417, 2, 1)),
      participants: ['e-shenzhou'],
    }),
    base('ev-lamp', '舊燈塔的火', null, null, { place: 'e-lighthouse' }),
    base('ev-oath', '沈舟的誓言', null, null, { participants: ['e-shenzhou'] }),
  ]
}

function relationsFor(scope: WorldScope): { relations: Relation[]; aliases: RelationAlias[] } {
  const rel = (
    id: string,
    sourceEntryId: string,
    targetEntryId: string,
    kind: string,
    bidirectional = false,
    origin: 'own' | 'group' = 'own',
  ): Relation => ({
    id,
    sourceEntryId,
    targetEntryId,
    kind,
    createdAt: NOW - 86_400_000,
    bidirectional,
    aliasesEnabled: true,
    origin: scope === 'group' ? 'own' : origin,
  })
  const relations = [
    rel('r-linmo-hgs', 'e-linmo', 'e-hgs', '隸屬', false, 'group'),
    rel('r-linmo-stone', 'e-linmo', 'e-tidestone', '持有'),
    rel('r-linmo-shenzhou', 'e-linmo', 'e-shenzhou', '同伴', true),
    rel('r-linmo-harbor', 'e-linmo', 'e-harbor', '出身'),
    rel('r-shenzhou-guild', 'e-shenzhou', 'e-boatguild', '隸屬'),
    rel('r-hgs-harbor', 'e-hgs', 'e-harbor', '駐地', false, 'group'),
    rel('r-laozhong-light', 'e-laozhong', 'e-lighthouse', '守護'),
    rel('r-customs-hgs', 'e-customs', 'e-hgs', '競爭', true, 'group'),
    rel('r-siege-harbor', 'e-siege', 'e-harbor', '發生地'),
    rel('r-stone-light', 'e-tidestone', 'e-lighthouse', '來自'),
  ]
  const aliases: RelationAlias[] = [
    { id: 'ra-1', relationId: 'r-linmo-hgs', text: '商會信差', sort: 0, side: 'source' },
    { id: 'ra-2', relationId: 'r-linmo-harbor', text: '港邊人', sort: 0, side: 'source' },
    { id: 'ra-3', relationId: 'r-linmo-shenzhou', text: '老林', sort: 0, side: 'target' },
  ]
  return { relations, aliases }
}

function rulesetsFor(): EffectiveRuleset[] {
  const gregorianMonths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((days, i) => ({
    name: `${i + 1} 月`,
    days,
  }))
  return [
    {
      offsetHours: 0,
      yearHours: 8760,
      id: 'gregorian',
      name: '格里曆',
      hoursPerDay: 24,
      minutesPerHour: 60,
      months: gregorianMonths,
      leap: 'gregorian',
      origin: 'builtin',
    },
    {
      offsetHours: 0,
      yearHours: 2880,
      id: 'rs-harbor',
      name: '灰港曆',
      hoursPerDay: 24,
      minutesPerHour: 60,
      months: [
        { name: '寒霜', days: 30 },
        { name: '潮漲', days: 31 },
        { name: '雨季', days: 30 },
        { name: '霧月', days: 29 },
      ],
      leap: 'none',
      origin: 'group',
    },
  ]
}

function session(scope: WorldScope): SessionInfo {
  if (scope === 'group') {
    return {
      kind: 'group',
      path: GROUP_FOLDER,
      id: 'grp-harbor',
      name: '灰港宇宙',
      groupStatus: null,
      groupId: null,
      groupFolder: null,
    }
  }
  return {
    kind: 'project',
    path: PROJECT_FOLDER,
    id: 'proj-harbor',
    name: '灰港之夜',
    groupStatus: 'attached',
    groupId: 'grp-harbor',
    groupFolder: GROUP_FOLDER,
  }
}

function registryFor(): Pick<SampleWorld, 'projects' | 'groups' | 'settings'> {
  return {
    projects: [
      {
        id: 'proj-harbor',
        path: PROJECT_FOLDER,
        name: '灰港之夜',
        groupId: 'grp-harbor',
        archived: false,
        lastOpened: NOW,
        wordCount: 38210,
        entryCount: 13,
        missing: false,
      },
      {
        id: 'proj-tide-arc',
        path: '/home/author/Novels/潮汐篇',
        name: '潮汐篇',
        groupId: 'grp-harbor',
        archived: false,
        lastOpened: NOW - 86_400_000,
        wordCount: 120,
        entryCount: 5,
        missing: false,
      },
      {
        id: 'proj-lighthouse',
        path: '/home/author/Novels/舊燈塔',
        name: '舊燈塔與潮汐石守護者的最後一夜',
        groupId: 'grp-harbor',
        archived: false,
        lastOpened: NOW - 86_400_000 * 7,
        wordCount: 18,
        entryCount: 2,
        missing: false,
      },
      {
        id: 'proj-tide',
        path: '/home/author/Novels/潮間帶',
        name: '潮間帶 Tidal',
        groupId: null,
        archived: false,
        lastOpened: NOW - 86_400_000 * 4,
        wordCount: 12480,
        entryCount: 4,
        missing: false,
      },
      {
        id: 'proj-fog',
        path: '/home/author/Novels/霧中的燈',
        name: '短篇 · 霧中的燈',
        groupId: null,
        archived: true,
        lastOpened: NOW - 86_400_000 * 90,
        wordCount: 4200,
        entryCount: 2,
        missing: false,
      },
      {
        id: 'proj-old',
        path: '/media/usb/old-draft',
        name: '舊稿 2019',
        groupId: null,
        archived: false,
        lastOpened: NOW - 86_400_000 * 400,
        wordCount: null,
        entryCount: null,
        missing: true,
      },
    ],
    groups: [
      {
        id: 'grp-harbor',
        path: GROUP_FOLDER,
        name: '灰港宇宙',
        lastOpened: NOW,
        projectCount: 3,
        missing: false,
      },
      {
        id: 'grp-dream',
        path: '/home/author/Worlds/夢境世界',
        name: '夢境世界',
        lastOpened: NOW - 86_400_000 * 120,
        projectCount: 0,
        missing: true,
      },
    ],
    settings: {
      defaultProjectsFolder: JSON.stringify('/home/author/Novels'),
      defaultGroupFolder: JSON.stringify(GROUP_FOLDER),
      groupFolderFollowsProject: 'false',
      inspectorPersistent: 'false',
      handleSyncByDefault: 'true',
    },
  }
}

function aliasesFor(entry: EffectiveEntry): EffectiveAlias[] {
  const primary: EffectiveAlias = {
    id: `al-${entry.id}-p`,
    text: entry.name,
    key: null,
    isPrimary: true,
    origin: entry.source === 'group' ? 'group' : 'own',
  }
  if (entry.id !== 'e-linmo') return [primary]
  return [
    primary,
    { id: 'al-linmo-boat', text: '船夫', key: 'boat', isPrimary: false, origin: 'own' },
    { id: 'al-linmo-stranger', text: '碼頭的外地人', key: null, isPrimary: false, origin: 'own' },
  ]
}

function summariesFor(entries: EffectiveEntry[], values: Record<string, EffectiveValue[]>, mentions: SampleWorld['mentionsByScene']): EntrySummary[] {
  const mentionCount = (entryId: string) =>
    Object.values(mentions).reduce((sum, rows) => sum + (rows.find((row) => row.entryId === entryId)?.count ?? 0), 0)
  return entries.map((entry) => ({
    id: entry.id,
    typeId: entry.typeId,
    handle: entry.handle,
    handleConflict: false,
    source: entry.source,
    name: entry.name,
    listValues: (values[entry.id] ?? [])
      .filter((value) => ['s-status', 's-faction', 's-fac-type', 's-loc-district'].includes(value.slotId))
      .map((value) => ({ slotId: value.slotId, valueJson: value.valueJson })),
    mentionCount: mentionCount(entry.id),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  }))
}

/** The sample world from the design boards: 灰港之夜 inside 灰港宇宙. `empty` keeps the registry and drops the content. */
export function buildSampleWorld(scope: WorldScope, variant: 'full' | 'empty' = 'full'): SampleWorld {
  const types: EffectiveType[] = TYPE_SEED.map((seed, sort) => ({
    entryType: {
      id: seed.id,
      name: seed.name,
      color: seed.color,
      shape: seed.shape,
      sort,
      systemKey: seed.id === 't-event' ? 'event' : null,
      undeletable: seed.id === 't-event',
    },
    source: scope === 'group' ? 'own' : seed.source,
  }))
  const slotsByType: Record<string, Slot[]> = {
    't-char': slotsFor('t-char', CHARACTER_SLOTS, 'own'),
  }
  for (const [typeId, seeds] of Object.entries(OTHER_SLOTS)) {
    slotsByType[typeId] = slotsFor(typeId, seeds, scope === 'group' ? 'own' : 'group')
  }
  const eventEntries = eventEntriesFor(scope)
  // Each timeline event is an entry of the event type too, as in the database, so the panel can open it.
  const eventSeeds: EntrySeed[] = eventEntries.map((event) => ({ id: event.id, typeId: 't-event', name: event.name, handle: event.id, source: event.source }))
  const entries = [...ENTRY_SEEDS, ...eventSeeds].map((seed) => entryFromSeed(seed, scope))
  const valuesByEntry: Record<string, EffectiveValue[]> = {}
  const aliasesByEntry: Record<string, EffectiveAlias[]> = {}
  const overridesByEntry: Record<string, string[]> = {}
  for (const entry of entries) {
    valuesByEntry[entry.id] = valuesFor(entry.id, entry.typeId, scope)
    aliasesByEntry[entry.id] = aliasesFor(entry)
    overridesByEntry[entry.id] = entry.source === 'overridden' ? ['s-age', 's-status', 's-faction'] : []
  }
  const manuscript = manuscriptNodes()
  const mentionsByScene = mentionsFor(manuscript)
  const { relations, aliases } = relationsFor(scope)
  const world: SampleWorld = {
    scope,
    session: session(scope),
    types,
    slotsByType,
    entries,
    summaries: summariesFor(entries, valuesByEntry, mentionsByScene),
    valuesByEntry,
    aliasesByEntry,
    overridesByEntry,
    relations,
    relationAliases: aliases,
    relationKinds: ['隸屬', '持有', '同伴', '出身', '駐地', '追查', '發生地', '競爭', '管轄', '鄰近', '守護', '來自'],
    derivedAliases: {
      'e-linmo': [
        {
          key: '隸屬:hgs',
          relationId: 'r-linmo-hgs',
          side: 'source',
          otherEntryId: 'e-hgs',
          otherHandle: 'hgs',
          head: '隸屬',
          values: [{ id: 'ra-1', text: '商會信差', sort: 0 }],
          valueIds: ['ra-1'],
          aliasesEnabled: true,
        },
      ],
    },
    aliasOptions: {
      'e-linmo': [
        { id: 'al-linmo-p', text: '林默', kind: 'entry' },
        { id: 'al-linmo-boat', text: '船夫', kind: 'entry' },
        { id: 'ra-1', text: '商會信差', kind: 'relation' },
      ],
    },
    lanes: lanesFor(scope),
    eventEntries,
    events: [],
    manuscript,
    mentionsByScene,
    rulesets: rulesetsFor(),
    graphPositions: [
      { entryId: 'e-linmo', x: 0, y: 0, pinned: true },
      { entryId: 'e-harbor', x: -260, y: 120, pinned: false },
      { entryId: 'e-hgs', x: 240, y: -90, pinned: false },
      { entryId: 'e-tidestone', x: -40, y: 210, pinned: false },
    ],
    graphSettings: structuredClone(GRAPH_SETTINGS_DEFAULTS),
    ...registryFor(),
  }
  return variant === 'empty' ? emptied(world) : world
}

function emptied(world: SampleWorld): SampleWorld {
  return {
    ...world,
    types: [],
    slotsByType: {},
    entries: [],
    summaries: [],
    valuesByEntry: {},
    aliasesByEntry: {},
    overridesByEntry: {},
    relations: [],
    relationAliases: [],
    derivedAliases: {},
    lanes: [],
    eventEntries: [],
    events: [],
    manuscript: [],
    mentionsByScene: {},
    graphPositions: [],
  }
}
