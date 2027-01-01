import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getManuscriptTree, setManuscriptBody, type ManuscriptNode } from '@/api/manuscript'
import { encodeBody } from '@/utils/manuscriptText'
import { useSettingsStore } from '@/stores/settings'
import { useToastStore } from '@/stores/toast'
import FocusView from './FocusView.vue'

const { route, router } = vi.hoisted(() => ({
  route: { path: '/write/s1', query: { mode: 'focus', keep: '1' } as Record<string, string> },
  router: { replace: vi.fn() },
}))

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => route,
  useRouter: () => router,
}))
vi.mock('@/api/manuscript')
vi.mock('@/api/mention', () => ({
  resolveMention: vi.fn(),
  resolveMentionIds: vi.fn(),
  convertLiteralMentions: vi.fn(async (texts: string[]) => texts),
}))
vi.mock('@/api/timeline', () => ({ listDerivedAliases: vi.fn(async () => []) }))
vi.mock('@/api/summary', () => ({ listEntrySummaries: vi.fn(async () => []) }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onCloseRequested: async () => () => {} }),
}))

const tree: ManuscriptNode[] = [
  { id: 's1', parentId: 'c1', kind: 'scene', title: '場景 3.2', bodyJson: encodeBody('雨從黃昏'), wordCount: 4, wordCountAll: 4, sort: 0 },
]

let wrapper: VueWrapper | null = null

async function mountFocus(props: { closing?: boolean } = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  wrapper = mount(FocusView, {
    props: { sceneId: 's1', title: '場景 3.2', ...props },
    global: { plugins: [pinia] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

function field(): HTMLTextAreaElement {
  return document.querySelector<HTMLTextAreaElement>('.nl-focus textarea')!
}

function pressEscape(target: EventTarget = window, init: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...init }))
}

beforeEach(() => {
  vi.mocked(getManuscriptTree).mockResolvedValue(tree)
  vi.mocked(setManuscriptBody).mockResolvedValue(undefined as never)
  route.query = { mode: 'focus', keep: '1' }
  router.replace.mockReset()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('FocusView', () => {
  it('teleports a full-window region with the scene title in the bar', async () => {
    await mountFocus()
    const region = document.querySelector<HTMLElement>('.nl-focus')
    expect(region).not.toBeNull()
    expect(region!.getAttribute('aria-label')).toContain('專注模式')
    expect(region!.querySelector('.nl-focus__title')!.textContent).toBe('場景 3.2')
    expect(region!.querySelector('.nl-focus__hint')!.textContent).toContain('Esc')
  })

  it('marks the region while the status bar shows over its foot', async () => {
    await mountFocus()
    const region = () => document.querySelector('.nl-focus')!
    expect(region().classList).not.toContain('nl-focus--status')
    useToastStore().push('Disk full')
    await flushPromises()
    expect(region().classList).toContain('nl-focus--status')
    useSettingsStore().focusStatusBar = 'never'
    await flushPromises()
    expect(region().classList).not.toContain('nl-focus--status')
  })

  it('shows the scene text in the editable prose field', async () => {
    await mountFocus()
    expect(field().getAttribute('aria-label')).toContain('場景內容')
    expect(field().value).toBe('雨從黃昏')
  })

  it('dims every paragraph but the one holding the caret', async () => {
    vi.mocked(getManuscriptTree).mockResolvedValue([{ ...tree[0], bodyJson: encodeBody('甲\n乙\n丙') }])
    await mountFocus()
    field().dispatchEvent(new Event('focus'))
    await flushPromises()
    field().setSelectionRange(2, 2)
    document.dispatchEvent(new Event('selectionchange'))
    await flushPromises()
    const dimmed = [...document.querySelectorAll('.nl-focus .mt-mirror .is-dim')].map((span) => span.textContent)
    expect(dimmed).toEqual(['甲\n', '\n丙'])
  })

  it('exits focus on Esc by removing only the mode query', async () => {
    await mountFocus()
    pressEscape()
    expect(router.replace).toHaveBeenCalledWith({ path: '/write/s1', query: { keep: '1' } })
  })

  it('leaves Esc to the mention picker when it has already handled the key', async () => {
    await mountFocus()
    field().addEventListener('keydown', (event) => event.preventDefault())
    pressEscape(field())
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('ignores Esc during IME composition', async () => {
    await mountFocus()
    pressEscape(window, { isComposing: true })
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('ignores Esc from the alias menu', async () => {
    await mountFocus()
    const menu = document.createElement('div')
    menu.className = 'mt-menu'
    document.querySelector('.nl-focus')!.append(menu)
    pressEscape(menu)
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('ignores Esc while the overlay is closing', async () => {
    await mountFocus({ closing: true })
    pressEscape()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('settles a pending edit so the save reaches the backend before settle resolves', async () => {
    await mountFocus()
    await field().dispatchEvent(new Event('focus'))
    await flushPromises()
    field().value = '雨停了'
    field().dispatchEvent(new Event('input'))
    await (wrapper!.vm as unknown as { settle: () => Promise<void> }).settle()
    expect(setManuscriptBody).toHaveBeenCalledTimes(1)
    expect(setManuscriptBody).toHaveBeenCalledWith('s1', encodeBody('雨停了'), 3, 3, { mergeWindowMinutes: 30, retention: 200 })
  })

  it('returns focus to the element that was focused before it opened', async () => {
    const button = document.createElement('button')
    document.body.append(button)
    button.focus()
    await mountFocus()
    wrapper!.unmount()
    wrapper = null
    expect(document.activeElement).toBe(button)
  })
})
