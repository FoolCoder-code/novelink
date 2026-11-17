<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { colorVar } from '@/db/entityVisual'
import ContextMenu from '@/ui/UiContextMenu.vue'
import ViewBar from '@/ui/UiViewBar.vue'
import type { EntrySummary } from '@/api/summary'
import { createEntry, type EntrySource, type Slot } from '@/api/world'
import { parseOptions, parseValue, summarizeValue, type Options, type Value } from '@/db/slots'
import { useLabel } from '@/i18n/label'
import { systemTypeTitle } from '@/db/typeTitle'
import type { MenuItem } from '@/composables/menuModel'
import { useEntryMenu } from '@/composables/useEntryMenu'
import { useEntryNavigation } from '@/composables/useEntryNavigation'
import { useDbStore } from '@/stores/db'
import { useDbViewPrefsStore, type SortKey, type ViewKey, type ViewPrefs } from '@/stores/dbViewPrefs'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import OriginBadge from '@/ui/UiOriginBadge.vue'
import UiButton from '@/ui/UiButton.vue'
import UiIcon from '@/ui/UiIcon.vue'
import UiInput from '@/ui/UiInput.vue'
import UiShapeMark from '@/ui/UiShapeMark.vue'

interface Group {
  key: string
  label: string
  items: EntrySummary[]
}

interface OpenMenu {
  entry: EntrySummary
  x: number
  y: number
  /** The row's link, which gets focus back when the menu closes. */
  returnTo: HTMLElement
}

const SOURCE_ORDER: string[] = ['own', 'group', 'overridden']

const db = useDbStore()
const session = useSessionStore()
const toast = useToastStore()
const label = useLabel()
const route = useRoute()
const router = useRouter()
const entryNav = useEntryNavigation()
const entryMenu = useEntryMenu()
const viewPrefs = useDbViewPrefsStore()

const query = ref('')
const creating = ref(false)
const menu = ref<OpenMenu | null>(null)

const prefix = computed(() => (session.kind === 'group' ? '/group/db' : '/db'))
const typeId = computed(() => String(route.params.typeId ?? ''))
const entryId = computed(() => (typeof route.params.entryId === 'string' ? route.params.entryId : null))
const type = computed(() => db.typeById(typeId.value))
const newEntryReason = computed(() =>
  type.value?.entryType.systemKey === 'event' ? label('事件請在時間軸新增', 'Add events from the timeline') : undefined,
)
const slots = computed(() => db.slots[typeId.value] ?? [])
const listSlots = computed(() => slots.value.filter((s) => s.showInList).sort((a, b) => a.sort - b.sort))
const all = computed(() => db.summaries.filter((s) => s.typeId === typeId.value))
const count = computed(() => db.counts[typeId.value] ?? all.value.length)
const typeInherited = computed(() => db.inheritedCounts[typeId.value] ?? 0)
const firstTypeTo = computed(() => (db.types[0] ? `${prefix.value}/${db.types[0].entryType.id}` : prefix.value))

const groupOptions = computed(() => [
  { value: 'none', label: label('無', 'None') },
  { value: 'source', label: label('來源', 'Source') },
  ...listSlots.value.map((s) => ({ value: s.id, label: s.name })),
])
const sortOptions = computed(() => [
  { value: 'name', label: label('名稱', 'Name') },
  { value: 'mentions', label: label('提及次數', 'Mentions') },
  { value: 'updated', label: label('最近更新', 'Updated') },
  { value: 'created', label: label('建立時間', 'Created') },
])
const viewOptions = computed(() => [
  { value: 'list', label: label('列表', 'List'), icon: 'list' as const },
  { value: 'grid', label: label('格狀', 'Grid'), icon: 'columns' as const },
  { value: 'table', label: label('表格', 'Table'), icon: 'table' as const },
])

const scopeId = computed(() => session.info?.id ?? '')
const savedPrefs = computed(() => viewPrefs.prefsFor(scopeId.value, typeId.value))

function savePrefs(patch: Partial<ViewPrefs>) {
  if (scopeId.value) void viewPrefs.update(scopeId.value, typeId.value, patch)
}

// A saved group whose slot was deleted reads as no grouping.
const groupKey = computed({
  get: () => (groupOptions.value.some((o) => o.value === savedPrefs.value.group) ? savedPrefs.value.group : 'none'),
  set: (group: string) => savePrefs({ group }),
})
const sortKey = computed({
  get: () => savedPrefs.value.sort,
  set: (sort: SortKey) => savePrefs({ sort }),
})
const viewKey = computed({
  get: () => savedPrefs.value.view,
  set: (view: ViewKey) => savePrefs({ view }),
})

function entryTo(id: string): string {
  return entryNav.entryPath(typeId.value, id)
}

function cellText(s: EntrySummary, slot: Slot): string {
  const lv = s.listValues.find((v) => v.slotId === slot.id)
  if (!lv) return ''
  const options = parseOptions(slot.kind, slot.optionsJson) as Options
  const value = parseValue(slot.kind, options, lv.valueJson)
  return summarizeValue(slot.kind, options, value, { entryNames: db.names })
}

function subtitle(s: EntrySummary): string {
  return listSlots.value
    .map((slot) => cellText(s, slot))
    .filter((text) => text !== '')
    .join(' · ')
}

function inheritedLabel(n: number): string {
  return label(`繼承自群組 ${n} 個`, 'Inherited from the group')
}

function sourceLabel(source: EntrySource): string {
  if (source === 'group') return label('群組', 'Group')
  if (source === 'overridden') return label('覆寫', 'Overridden')
  return label('自有', 'Own')
}

function inheritedIn(g: Group): number {
  return g.items.filter((s) => s.source !== 'own').length
}

function marker(s: EntrySummary): string {
  if (s.source === 'overridden') return `● ${label('覆寫', 'Overridden')}`
  return ''
}

function compare(key: SortKey): (a: EntrySummary, b: EntrySummary) => number {
  switch (key) {
    case 'mentions':
      return (a, b) => b.mentionCount - a.mentionCount
    case 'updated':
      return (a, b) => b.updatedAt - a.updatedAt
    case 'created':
      return (a, b) => b.createdAt - a.createdAt
    default:
      return (a, b) => a.name.localeCompare(b.name, 'zh-Hant')
  }
}

// The summary carries only the primary alias, so search matches names only.
const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  const matched = q ? all.value.filter((s) => s.name.toLowerCase().includes(q)) : all.value
  return [...matched].sort(compare(sortKey.value))
})

const groups = computed<Group[]>(() => {
  const slot = listSlots.value.find((s) => s.id === groupKey.value)
  if (groupKey.value !== 'source' && !slot) return [{ key: 'all', label: '', items: visible.value }]
  const byKey = new Map<string, Group>()
  for (const s of visible.value) {
    const key = slot ? cellText(s, slot) : s.source
    const groupName = slot ? key || label('未填', 'Empty') : sourceLabel(s.source)
    const group = byKey.get(key) ?? { key, label: groupName, items: [] }
    group.items.push(s)
    byKey.set(key, group)
  }
  const rank = (g: Group) => (slot ? (g.key === '' ? 1 : 0) : SOURCE_ORDER.indexOf(g.key))
  return [...byKey.values()].sort((a, b) => rank(a) - rank(b))
})

function relationIdsOf(value: Value): string[] {
  if (typeof value === 'string') return [value]
  return Array.isArray(value) ? (value as unknown[]).filter((v): v is string => typeof v === 'string') : []
}

// Relation targets need names before the subtitle can show them.
const relationIds = computed(() =>
  listSlots.value
    .filter((slot) => slot.kind === 'RELATION')
    .flatMap((slot) =>
      all.value.flatMap((s) => {
        const lv = s.listValues.find((v) => v.slotId === slot.id)
        if (!lv) return []
        const options = parseOptions(slot.kind, slot.optionsJson) as Options
        return relationIdsOf(parseValue(slot.kind, options, lv.valueJson))
      }),
    ),
)

watch(
  () => (db.typeById(typeId.value) ? typeId.value : null),
  (id) => {
    if (id) void db.selectType(id)
  },
  { immediate: true },
)

watch(relationIds, (ids) => void db.cacheNames(ids), { immediate: true })

watch(typeId, () => {
  query.value = ''
  menu.value = null
})

watch(
  [scopeId, typeId],
  ([scope, id]) => {
    if (scope) void viewPrefs.load(scope, id)
  },
  { immediate: true },
)

const menuItems = computed(() => (menu.value ? entryMenu.itemsFor(menu.value.entry) : []))

function rowLink(row: EventTarget | null): HTMLElement {
  const el = row as HTMLElement
  return el.querySelector<HTMLElement>('a') ?? el
}

function openMenu(entry: EntrySummary, returnTo: HTMLElement, pointer?: { x: number; y: number }) {
  if (menu.value?.entry.id === entry.id) return
  // A keyboard-invoked contextmenu event reports (0, 0); anchor to the row then.
  const rect = returnTo.getBoundingClientRect()
  const at = pointer && (pointer.x || pointer.y) ? pointer : { x: rect.left + 16, y: rect.bottom }
  menu.value = { entry, x: at.x, y: at.y, returnTo }
}

function onRowContext(event: MouseEvent, entry: EntrySummary) {
  event.preventDefault()
  openMenu(entry, rowLink(event.currentTarget), { x: event.clientX, y: event.clientY })
}

function onRowKey(event: KeyboardEvent, entry: EntrySummary) {
  if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
  event.preventDefault()
  openMenu(entry, rowLink(event.currentTarget))
}

function onMenuDismiss(returnFocus: boolean) {
  const open = menu.value
  menu.value = null
  if (!returnFocus || !open) return
  void nextTick(() => {
    if (open.returnTo.isConnected) open.returnTo.focus()
  })
}

async function onMenuSelect(item: MenuItem) {
  const open = menu.value
  menu.value = null
  if (!open) return
  await item.run()
  if (open.returnTo.isConnected) open.returnTo.focus()
}

async function create() {
  if (newEntryReason.value) return
  creating.value = true
  try {
    const entry = await createEntry(typeId.value, '新條目')
    await db.refresh()
    await router.push(entryTo(entry.id))
  } catch (e) {
    toast.pushError(e)
  } finally {
    creating.value = false
  }
}
</script>

<template>
  <section class="cat-root el">
    <template v-if="type">
      <header class="el__head">
        <div class="el__heading">
          <h1 class="el__title">{{ systemTypeTitle(type.entryType, label) }}</h1>
          <span class="el__count">{{ count }} ENTRIES</span>
          <span
            v-if="typeInherited > 0"
            class="el__inherited el__inherited--head"
            role="img"
            :aria-label="inheritedLabel(typeInherited)"
            :title="inheritedLabel(typeInherited)"
          >
            {{ typeInherited }} INHERITED
          </span>
        </div>
        <UiButton
          class="el__create"
          :aria-disabled="newEntryReason ? 'true' : undefined"
          :title="newEntryReason"
          :disabled="creating"
          @click="create"
        >
          <UiIcon name="plus" />
          {{ label('新增條目', 'New entry') }}
        </UiButton>
      </header>
      <div class="el__tools">
        <UiInput
          v-model="query"
          type="search"
          class="el__search"
          :aria-label="label('搜尋條目或別名', 'Search')"
          :placeholder="label('搜尋條目或別名', 'Search')"
        />
        <ViewBar
          v-model:group="groupKey"
          v-model:sort="sortKey"
          v-model:view="viewKey"
          :group-options="groupOptions"
          :sort-options="sortOptions"
          :view-options="viewOptions"
          compact
        />
      </div>

      <div class="el__body">
        <p v-if="db.loading && all.length === 0" class="el__state">{{ label('載入中', 'Loading') }}</p>
        <p v-else-if="all.length === 0" class="el__state">{{ label('尚無條目。按「新增條目」開始。', 'No entries yet. Press "New entry" to start.') }}</p>
        <p v-else-if="visible.length === 0" class="el__state">{{ label('沒有符合的條目。', 'No matching entries.') }}</p>

        <template v-else>
          <section v-for="g in groups" :key="g.key" class="el__group">
            <h2 v-if="g.label" class="el__group-title">
              <span>{{ g.label }}</span>
              <span class="el__group-meta">
                <span class="el__group-total">{{ g.items.length }}</span>
                <span
                  v-if="inheritedIn(g) > 0"
                  class="el__inherited"
                  role="img"
                  :aria-label="inheritedLabel(inheritedIn(g))"
                  :title="inheritedLabel(inheritedIn(g))"
                >
                  <UiIcon name="arrow-down" :size="11" />
                  {{ inheritedIn(g) }}
                </span>
              </span>
            </h2>

            <ul v-if="viewKey === 'list'" class="el__list">
              <li v-for="s in g.items" :key="s.id" @contextmenu="onRowContext($event, s)" @keydown="onRowKey($event, s)">
                <RouterLink v-slot="{ href, navigate }" :to="entryTo(s.id)" custom>
                  <a
                    :href="href"
                    class="el__row"
                    :aria-current="s.id === entryId ? 'page' : undefined"
                    @click="navigate"
                  >
                    <UiShapeMark :shape="type.entryType.shape" :color="colorVar(type.entryType.color)" />
                    <span class="el__text">
                      <span class="el__name">
                        <span class="el__name-text">{{ s.name }}</span>
                        {{ ' ' }}
                        <span class="el__handle">@{{ s.handle }}</span>
                        <OriginBadge v-if="s.source === 'group'" origin="group" />
                        <span v-else-if="marker(s)" class="el__marker">{{ marker(s) }}</span>
                        <span v-if="s.handleConflict" class="el__marker" :title="label('群組有另一個條目使用相同代號', 'Another entry in the group uses this handle')">{{ label('代號衝突', 'Handle conflict') }}</span>
                      </span>
                      <span class="el__sub">{{ subtitle(s) }}</span>
                    </span>
                    <span class="el__mentions">{{ s.mentionCount }}</span>
                  </a>
                </RouterLink>
              </li>
            </ul>

            <ul v-else-if="viewKey === 'grid'" class="el__grid">
              <li v-for="s in g.items" :key="s.id" @contextmenu="onRowContext($event, s)" @keydown="onRowKey($event, s)">
                <RouterLink v-slot="{ href, navigate }" :to="entryTo(s.id)" custom>
                  <a
                    :href="href"
                    class="el__card"
                    :aria-current="s.id === entryId ? 'page' : undefined"
                    @click="navigate"
                  >
                    <span class="el__card-head">
                      <UiShapeMark :shape="type.entryType.shape" :color="colorVar(type.entryType.color)" />
                      <span class="el__name">{{ s.name }}</span>
                      <span v-if="s.handleConflict" class="el__marker" :title="label('群組有另一個條目使用相同代號', 'Another entry in the group uses this handle')">{{ label('代號衝突', 'Handle conflict') }}</span>
                    </span>
                    <span class="el__sub">{{ subtitle(s) }}</span>
                    <span class="el__card-foot">
                      <OriginBadge v-if="s.source === 'group'" origin="group" />
                      <span v-else class="el__marker">{{ marker(s) }}</span>
                      <span class="el__mentions">{{ s.mentionCount }}</span>
                    </span>
                  </a>
                </RouterLink>
              </li>
            </ul>

            <table v-else class="el__table">
              <thead>
                <tr>
                  <th scope="col">{{ label('名稱', 'Name') }}</th>
                  <th scope="col">{{ label('來源', 'Source') }}</th>
                  <th scope="col">{{ label('提及', 'Mentions') }}</th>
                  <th v-for="slot in listSlots" :key="slot.id" scope="col">{{ slot.name }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="s in g.items" :key="s.id" @contextmenu="onRowContext($event, s)" @keydown="onRowKey($event, s)">
                  <td>
                    <RouterLink v-slot="{ href, navigate }" :to="entryTo(s.id)" custom>
                      <a
                        :href="href"
                        class="el__link"
                        :aria-current="s.id === entryId ? 'page' : undefined"
                        @click="navigate"
                      >{{ s.name }}</a>
                    </RouterLink>
                    <span v-if="s.handleConflict" class="el__marker" :title="label('群組有另一個條目使用相同代號', 'Another entry in the group uses this handle')">{{ label('代號衝突', 'Handle conflict') }}</span>
                  </td>
                  <td><OriginBadge v-if="s.source === 'group'" origin="group" /><template v-else>{{ sourceLabel(s.source) }}</template></td>
                  <td class="el__mentions">{{ s.mentionCount }}</td>
                  <td v-for="slot in listSlots" :key="slot.id">{{ cellText(s, slot) }}</td>
                </tr>
              </tbody>
            </table>
          </section>
        </template>
      </div>
      <ContextMenu
        v-if="menu && menuItems.length > 0"
        :x="menu.x"
        :y="menu.y"
        :rows="menuItems"
        :label="label('條目選單', 'Entry menu')"
        @select="onMenuSelect"
        @dismiss="onMenuDismiss"
      />
    </template>

    <div v-else class="el__state el__missing" role="status">
      <p v-if="db.loading">{{ label('載入中', 'Loading') }}</p>
      <template v-else>
        <p>{{ label('找不到這個類型', 'Type not found') }}</p>
        <UiButton :to="firstTypeTo">{{ label('回到第一個類型', 'Back to first type') }}</UiButton>
      </template>
    </div>
  </section>
</template>

<style scoped>
.el {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 320px;
  height: 100%;
  min-height: 0;
  flex: none;
  padding: var(--cat-space-4) var(--cat-space-3) 0;
  border-right: 1px solid var(--cat-ink);
}
.el__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--cat-space-2); margin-bottom: var(--cat-space-3); }
.el__heading { display: flex; align-items: baseline; gap: var(--cat-space-2); min-width: 0; }
.el__title { margin: 0; font: 700 var(--cat-text-lg) / 1.3 var(--cat-font-sans); }
.el__count { color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); font-variant-numeric: tabular-nums; }
.el__tools { display: grid; gap: var(--cat-space-2); margin-bottom: var(--cat-space-3); }
.el__search { width: 100%; }
.el__body { flex: 1 1 auto; min-height: 0; overflow: auto; padding-bottom: var(--cat-space-4); }
.el__state { margin: var(--cat-space-4) 0; color: var(--cat-sub); }
.el__missing { display: grid; justify-items: start; gap: var(--cat-space-3); }
.el__group { margin-bottom: var(--cat-space-3); }
.el__group-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--cat-space-2);
  margin: var(--cat-space-2) 0 var(--cat-space-1);
  padding-bottom: var(--cat-space-1);
  border-bottom: 1px solid var(--cat-line);
  color: var(--cat-sub);
  font: 500 var(--cat-text-sm) / 1.3 var(--cat-font-sans);
}
.el__group-meta { display: inline-flex; align-items: center; gap: var(--cat-space-2); }
.el__group-total,
.el__inherited { color: var(--cat-sub); font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); font-variant-numeric: tabular-nums; }
.el__inherited { display: inline-flex; align-items: center; gap: 2px; }
.el__inherited--head { display: inline; }
.el__list, .el__grid { display: grid; gap: var(--cat-space-1); margin: 0; padding: 0; list-style: none; }
.el__list { grid-template-columns: minmax(0, 1fr); }
.el__row {
  display: flex;
  align-items: center;
  gap: var(--cat-space-2);
  min-height: 40px;
  padding: var(--cat-space-1) var(--cat-space-2);
  color: var(--cat-ink);
  text-decoration: none;
  cursor: pointer;
}
.el__row:hover,
.el__card:hover { background: var(--cat-line-soft); }
/* The open entry is inverted, not coloured. */
.el__row[aria-current='page'],
.el__card[aria-current='page'] { background: var(--cat-sel); color: var(--cat-sel-ink); }
.el__row:focus-visible,
.el__card:focus-visible { outline: 2px solid var(--cat-focus); outline-offset: -2px; }
.el__text { display: grid; flex: 1 1 auto; min-width: 0; }
.el__name { display: flex; align-items: center; gap: var(--cat-space-2); min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.el__name-text { align-self: baseline; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.el__handle { align-self: baseline; flex: none; opacity: 0.7; font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); white-space: nowrap; }
.el__sub { opacity: 0.7; font-size: var(--cat-text-sm); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.el__marker { flex: none; opacity: 0.7; font-size: var(--cat-text-sm); }
.el__mentions { flex: none; opacity: 0.7; font: 400 var(--cat-text-sm) / 1.3 var(--cat-font-mono); font-variant-numeric: tabular-nums; }
.el__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.el__card {
  display: grid;
  gap: var(--cat-space-2);
  padding: var(--cat-space-3);
  border: 1px solid var(--cat-ink);
  border-radius: var(--cat-radius);
  background: var(--cat-panel);
  color: var(--cat-ink);
  text-decoration: none;
  cursor: pointer;
}
.el__card-head { display: flex; align-items: center; gap: var(--cat-space-2); min-width: 0; }
.el__card-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--cat-space-2); }
.el__table { width: 100%; border-collapse: collapse; font-size: var(--cat-text-sm); }
.el__table th { padding: var(--cat-space-1) var(--cat-space-2); border-bottom: 1px solid var(--cat-ink); color: var(--cat-sub); font-weight: 500; text-align: left; }
.el__table td { padding: var(--cat-space-2); border-bottom: 1px solid var(--cat-line); vertical-align: top; }
.el__table .el__mentions { text-align: right; }
.el__link { color: var(--cat-ink); text-decoration: none; }
.el__link[aria-current='page'] { font-weight: 700; text-decoration: underline; }
</style>
