import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listRegistryProjects } from '@/api/registry'
import type { SessionInfo } from '@/api/session'
import { listEntrySummaries, type EntrySummary } from '@/api/summary'
import { listEntryAliases } from '@/api/world'
import { useDbStore } from '@/stores/db'
import { usePaletteStore } from '@/stores/palette'
import { useSessionStore } from '@/stores/session'
import { useThemeStore } from '@/stores/theme'
import CommandPalette from './CommandPalette.vue'

vi.mock('@/api/registry')
vi.mock('@/api/summary')
vi.mock('@/api/world')

const projectInfo: SessionInfo = {
  kind: 'project',
  path: '/p/novel',
  id: 'p1',
  name: '長篇 Novel',
  groupStatus: 'none',
  groupId: null,
  groupFolder: null,
}

const entries = [
  { id: 'e1', typeId: 'faction', name: '船工公會', source: 'own' },
  { id: 'e2', typeId: 'character', name: '林默', source: 'own' },
  { id: 'e3', typeId: 'place', name: '海', source: 'own' },
] as unknown as EntrySummary[]

const types = [
  { entryType: { id: 'character', name: '角色', color: 'entity-character', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source: 'own' },
  { entryType: { id: 'faction', name: '勢力', color: 'entity-faction', shape: 'diamond', sort: 1, systemKey: null, undeletable: false }, source: 'own' },
  { entryType: { id: 'place', name: '地點', color: 'entity-place', shape: 'hexagon', sort: 2, systemKey: null, undeletable: false }, source: 'own' },
] as const

let wrapper: VueWrapper | undefined

async function setup(info: SessionInfo | null = projectInfo) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
  })
  await router.push('/overview')
  const session = useSessionStore()
  session.info = info
  const db = useDbStore()
  db.types = [...types]
  const palette = usePaletteStore()
  wrapper = mount(CommandPalette, { attachTo: document.body, global: { plugins: [pinia, router] } })
  palette.open()
  await flushPromises()
  return { router, palette, theme: useThemeStore(), input: wrapper.find('input') }
}

const optionTexts = () => wrapper!.findAll('[role="option"]').map((o) => o.text())
const headings = () => wrapper!.findAll('[role="presentation"]').map((h) => h.text())

beforeEach(() => {
  localStorage.clear()
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia
  vi.mocked(listEntrySummaries).mockResolvedValue(entries)
  vi.mocked(listEntryAliases).mockImplementation(async (id: string) =>
    id === 'e2' ? [{ id: 'a1', text: '船夫', key: null, isPrimary: true, origin: 'own' }] : [],
  )
  vi.mocked(listRegistryProjects).mockResolvedValue([])
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

describe('CommandPalette shell', () => {
  it('renders nothing while closed', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)*', component: { render: () => null } }] })
    wrapper = mount(CommandPalette, { global: { plugins: [pinia, router] } })
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('opens as a modal dialog with a combobox that points at the listbox and active row', async () => {
    const { input } = await setup()
    const dialog = wrapper!.find('[role="dialog"]')
    expect(dialog.attributes('aria-modal')).toBe('true')
    expect(input.attributes('role')).toBe('combobox')
    const listbox = wrapper!.find('[role="listbox"]')
    expect(input.attributes('aria-controls')).toBe(listbox.attributes('id'))
    expect(input.attributes('aria-activedescendant')).toBe('nl-palette-option-0')
    expect(wrapper!.findAll('[role="group"]').length).toBe(1)
  })

  it('shows only the actions section for an empty query, with no empty entries header', async () => {
    await setup()
    expect(headings()).toEqual(['動作'])
    expect(optionTexts()).toHaveLength(10)
  })

  it('keeps focus in the input and stops Tab from leaving the dialog', async () => {
    const { input } = await setup()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    input.element.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(true)
  })

  it('returns focus to the element focused before it opened when Esc closes it', async () => {
    const button = document.createElement('button')
    document.body.append(button)
    button.focus()
    const { input, palette } = await setup()
    expect(document.activeElement).toBe(input.element)
    await input.trigger('keydown', { key: 'Escape' })
    expect(palette.isOpen).toBe(false)
    expect(document.activeElement).toBe(button)
  })
})

describe('CommandPalette keyboard', () => {
  it('moves the active row with arrows, Home and End and wraps at the ends', async () => {
    const { input } = await setup()
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(input.attributes('aria-activedescendant')).toBe('nl-palette-option-1')
    await input.trigger('keydown', { key: 'End' })
    expect(input.attributes('aria-activedescendant')).toBe('nl-palette-option-9')
    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(input.attributes('aria-activedescendant')).toBe('nl-palette-option-0')
    await input.trigger('keydown', { key: 'ArrowUp' })
    expect(input.attributes('aria-activedescendant')).toBe('nl-palette-option-9')
    await input.trigger('keydown', { key: 'Home' })
    expect(input.attributes('aria-activedescendant')).toBe('nl-palette-option-0')
    expect(wrapper!.findAll('[aria-selected="true"]')).toHaveLength(1)
  })

  it('runs the active row on Enter, closes, and navigates through the router', async () => {
    const { input, palette, router } = await setup()
    await input.setValue('船夫')
    await vi.waitFor(() => expect(optionTexts()[0]).toContain('林默'))
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(palette.isOpen).toBe(false)
    expect(router.currentRoute.value.path).toBe('/db/character/e2')
  })
})

describe('CommandPalette entry search', () => {
  it('finds an entry by its primary alias and notes the matched alias', async () => {
    await setup()
    await wrapper!.find('input').setValue('船夫')
    await vi.waitFor(() => expect(wrapper!.text()).toContain('別名「船夫」符合'))
    expect(headings()).toEqual(['條目'])
    expect(wrapper!.text()).toContain('角色')
  })

  it('finds an entry by name without an alias note', async () => {
    await setup()
    await wrapper!.find('input').setValue('海')
    await vi.waitFor(() => expect(optionTexts()[0]).toContain('海'))
    expect(wrapper!.text()).not.toContain('符合')
  })

  it('shows one plain no-results line when nothing matches', async () => {
    await setup()
    await wrapper!.find('input').setValue('zzzz')
    await vi.waitFor(() => expect(wrapper!.text()).toContain('沒有符合的項目'))
    expect(wrapper!.find('[role="listbox"]').findAll('[role="option"]')).toHaveLength(0)
  })

  it('searches nothing without a session and shows the global actions', async () => {
    await setup(null)
    expect(optionTexts()).toHaveLength(3)
    expect(optionTexts().join(' ')).toContain('專案')
    expect(vi.mocked(listEntrySummaries)).not.toHaveBeenCalled()
  })
})

describe('CommandPalette actions', () => {
  it('toggles the theme through the store and closes', async () => {
    const { input, palette, theme } = await setup()
    await input.setValue('theme')
    await vi.waitFor(() => expect(optionTexts()).toHaveLength(1))
    await input.trigger('keydown', { key: 'Enter' })
    expect(theme.choice).toBe('light')
    expect(palette.isOpen).toBe(false)
  })

  it('offers the version switch only when a counterpart exists', async () => {
    await setup({ ...projectInfo, groupStatus: 'attached', groupId: 'g1', groupFolder: '/g/world' })
    expect(optionTexts().join(' ')).toContain('切換到群組 View')
    wrapper!.unmount()
    wrapper = undefined
    document.body.innerHTML = ''
    await setup()
    expect(optionTexts().join(' ')).not.toContain('切換到')
  })

  it('navigates from a nav action through the router', async () => {
    const { input, router } = await setup()
    await input.setValue('時間軸')
    await vi.waitFor(() => expect(optionTexts()).toHaveLength(1))
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/timeline')
  })
})

describe('CommandPalette footer', () => {
  it('keeps each key hint on one line and lets only the entry hint ellipsize', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/palette/CommandPalette.vue'), 'utf8')
    const rule = (selector: string) => css.slice(css.indexOf(`${selector} {`), css.indexOf('}', css.indexOf(`${selector} {`)))
    expect(rule('.nl-palette__key')).toMatch(/white-space:\s*nowrap/)
    expect(rule('.nl-palette__key')).toMatch(/flex:\s*none/)
    expect(rule('.nl-palette__hint')).toMatch(/text-overflow:\s*ellipsis/)
  })
})
