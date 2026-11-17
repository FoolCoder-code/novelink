import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pickFolder } from '@/api/dialog'
import { getSetting, listRegistryGroups, listRegistryProjects, type GroupRecord } from '@/api/registry'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import NewProjectView from './NewProjectView.vue'

vi.mock('@/api/dialog')
vi.mock('@/api/registry')
vi.mock('@/api/session')

type Props = { groups: GroupRecord[] }
const mounted: VueWrapper[] = []

function group(overrides: Partial<GroupRecord>): GroupRecord {
  return { id: 'g1', path: '/home/me/World', name: '世界觀', lastOpened: 0, projectCount: 0, missing: false, ...overrides }
}

function setup(props: Partial<Props> = {}) {
  const pinia: Pinia = createPinia()
  setActivePinia(pinia)
  vi.mocked(listRegistryGroups).mockResolvedValue(props.groups ?? [])
  vi.mocked(listRegistryProjects).mockResolvedValue([])
  const history = createMemoryHistory()
  history.replace('/projects/new')
  const router = createRouter({
    history,
    routes: ['/projects', '/projects/new'].map((path) => ({ path, component: { render: () => null } })),
  })
  const wrapper = mount(NewProjectView, { attachTo: document.body, global: { plugins: [pinia, router] } })
  mounted.push(wrapper)
  const session = useSessionStore()
  return { wrapper, session, router, toast: useToastStore() }
}

const byId = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T | null
const buttonWith = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement
const primary = () => document.querySelector('[data-ui="button:primary"]') as HTMLButtonElement
const templateCards = () => document.querySelectorAll<HTMLElement>('[aria-labelledby="np-template"] [role="radio"]')

beforeEach(() => {
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(pickFolder).mockResolvedValue(null)
})

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  document.body.innerHTML = ''
})

describe('NewProjectView shell', () => {
  it('is a page in the window, not a dialog, named by its heading', () => {
    setup()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.querySelector('[aria-modal]')).toBeNull()
    expect(document.querySelector('h1')?.textContent).toContain('新增專案')
  })

  it('focuses the name field when the page opens', async () => {
    setup()
    await flushPromises()
    expect(document.activeElement).toBe(byId('np-name'))
  })

  it('goes back to the project list on Cancel, and not on Esc', async () => {
    const { wrapper, router } = setup()
    await router.isReady()
    await wrapper.get('form').trigger('keydown', { key: 'Escape' })
    expect(router.currentRoute.value.path).toBe('/projects/new')
    buttonWith('取消').click()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/projects')
  })

  it('switches between project and group with the kind toggle', async () => {
    const { wrapper } = setup()
    const radios = wrapper.findAll('[role="radio"]')
    expect(radios[0].attributes('aria-checked')).toBe('true')
    await radios[1].trigger('click')
    expect(radios[1].attributes('aria-checked')).toBe('true')
    expect(radios[0].attributes('aria-checked')).toBe('false')
    expect(wrapper.find('h1').text()).toContain('新增群組')
    expect(wrapper.find('label[for="np-name"]').text()).toContain('群組名稱')
  })
})

describe('NewProjectView fields', () => {
  it('prefills the location from the default projects folder setting', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify('/home/me/Novelink'))
    setup()
    await flushPromises()
    expect(getSetting).toHaveBeenCalledWith('defaultProjectsFolder')
    expect(byId('np-location')?.value).toBe('/home/me/Novelink')
  })

  it('ignores a malformed setting', async () => {
    vi.mocked(getSetting).mockResolvedValue('not json')
    setup()
    await flushPromises()
    expect(byId('np-location')?.value).toBe('')
  })

  it('ignores a failing setting read', async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error('boom'))
    setup()
    await flushPromises()
    expect(byId('np-location')?.value).toBe('')
  })

  it('sets the location from Browse', async () => {
    vi.mocked(pickFolder).mockResolvedValue('/picked')
    const { wrapper } = setup()
    await flushPromises()
    await wrapper.find('.np-browse').trigger('click')
    await flushPromises()
    expect(pickFolder).toHaveBeenCalledWith('選擇位置 Choose location')
    expect(byId('np-location')?.value).toBe('/picked')
  })

  it('keeps the location when Browse is cancelled', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify('/home/me/Novelink'))
    const { wrapper } = setup()
    await flushPromises()
    await wrapper.find('.np-browse').trigger('click')
    await flushPromises()
    expect(byId('np-location')?.value).toBe('/home/me/Novelink')
  })

  it('shows the final path in the read-only Location field', async () => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify('/home/me/Novelink'))
    const { wrapper } = setup()
    await flushPromises()
    const field = byId('np-location')!
    expect(field.readOnly).toBe(true)
    expect(field.getAttribute('aria-label')).toBe('位置（最終路徑） Location (final path)')
    expect(field.value).toBe('/home/me/Novelink')
    await wrapper.find('#np-name').setValue('我的 小說/草稿')
    expect(field.value).toBe('/home/me/Novelink/我的 小說-草稿')
    expect(wrapper.find('#np-location-msg').exists()).toBe(false)
  })

  it.each([
    ['/home/me/', 'Novel', '/home/me/Novel'],
    ['/home/me/', '', '/home/me/'],
    ['/home/me/Novelink', '   ', '/home/me/Novelink'],
    ['/home/me/Novelink', '///', '/home/me/Novelink'],
    ['/home/me/Novelink', 'My Novel', '/home/me/Novelink/My Novel'],
  ])('shows the final path for location %s and name %j as %s', async (location, nameValue, expected) => {
    vi.mocked(getSetting).mockResolvedValue(JSON.stringify(location))
    const { wrapper } = setup()
    await flushPromises()
    await wrapper.find('#np-name').setValue(nameValue)
    expect(byId('np-location')?.value).toBe(expected)
  })

  it('loads the groups itself, and offers only non-missing ones in the group select', async () => {
    const groups = [group({ id: 'g1', name: '世界觀' }), group({ id: 'g2', name: '舊群組', missing: true })]
    const { wrapper } = setup({ groups })
    await flushPromises()
    const options = wrapper.findAll('#np-group option').map((o) => o.attributes('value'))
    expect(options).toEqual(['', 'g1'])
  })

  it('hides the group select and template in group mode', async () => {
    const { wrapper } = setup()
    expect(wrapper.find('#np-group').exists()).toBe(true)
    expect(templateCards()).toHaveLength(3)
    await wrapper.findAll('[role="radio"]')[1].trigger('click')
    expect(wrapper.find('#np-group').exists()).toBe(false)
    expect(templateCards()).toHaveLength(0)
  })
})

describe('NewProjectView template cards', () => {
  it('renders each template as a name element and a description element', () => {
    setup()
    const cards = templateCards()
    expect(cards).toHaveLength(3)
    const novel = cards[1]
    expect(novel.querySelector('[data-ui="choice-name"]')?.textContent).toBe('長篇小說 Novel')
    expect(novel.querySelector('[data-ui="choice-desc"]')?.textContent).toBe('卷／章／場景 Volumes / chapters / scenes')
    expect(novel.textContent).not.toContain(' — ')
    expect(novel.querySelector('br')).toBeNull()
  })

  it('names the radio with both lines', () => {
    setup()
    const novel = templateCards()[1]
    expect(novel.getAttribute('role')).toBe('radio')
    expect(novel.getAttribute('aria-label')).toBe('長篇小說 Novel 卷／章／場景 Volumes / chapters / scenes')
  })

  it('keeps the selected card marked by aria-checked after a click', async () => {
    const { wrapper } = setup()
    const cards = wrapper.findAll('[aria-labelledby="np-template"] [role="radio"]')
    await cards[2].trigger('click')
    expect(cards.map((c) => c.attributes('aria-checked'))).toEqual(['false', 'false', 'true'])
  })
})

describe('NewProjectView validation', () => {
  it('marks the name invalid only after a submit attempt', async () => {
    const { wrapper } = setup()
    await wrapper.find('#np-name').setValue('   ')
    expect(byId('np-name')?.getAttribute('aria-invalid')).toBeNull()
    await wrapper.find('form').trigger('submit')
    expect(byId('np-name')?.getAttribute('aria-invalid')).toBe('true')
    expect(byId('np-name')?.closest('[data-ui="field"]')?.getAttribute('data-invalid')).toBe('true')
  })

  it('keeps the primary button enabled and toasts the name problem first', async () => {
    const { wrapper, toast } = setup()
    await flushPromises()
    expect(primary().disabled).toBe(false)
    primary().focus()
    expect(document.activeElement).toBe(primary())
    await wrapper.find('form').trigger('submit')
    expect(toast.current).toMatchObject({ text: '請輸入名稱 Enter a name', kind: 'error' })
    expect(document.activeElement).toBe(byId('np-name'))
    expect(byId('np-location')?.getAttribute('aria-invalid')).toBe('true')
  })

  it('toasts the location problem and focuses the location field when only the name is set', async () => {
    const { wrapper, toast, session } = setup()
    const spy = vi.spyOn(session, 'createProject')
    await wrapper.find('#np-name').setValue('新專案')
    await wrapper.find('form').trigger('submit')
    expect(toast.current?.text).toBe('請選擇位置 Choose a location')
    expect(document.activeElement).toBe(byId('np-location'))
    expect(spy).not.toHaveBeenCalled()
  })

  it('has exactly one primary button', () => {
    setup()
    expect(document.querySelectorAll('[data-ui="button:primary"]')).toHaveLength(1)
  })
})

async function readyForm(props: Partial<Props> = {}) {
  vi.mocked(getSetting).mockResolvedValue(JSON.stringify('/home/me/Novelink'))
  const ctx = setup(props)
  await flushPromises()
  await ctx.wrapper.find('#np-name').setValue('My Novel')
  return ctx
}

describe('NewProjectView submit', () => {
  it('creates a blank project without opening it, toasts, and goes back to the project list', async () => {
    const { wrapper, session, toast, router } = await readyForm()
    const spy = vi.spyOn(session, 'createProject').mockResolvedValue(true)
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(spy).toHaveBeenCalledWith('/home/me/Novelink/My Novel', 'My Novel', null, 'blank', false)
    expect(toast.current).toMatchObject({ text: '已建立專案「My Novel」 Created project "My Novel"', kind: 'success' })
    expect(router.currentRoute.value.path).toBe('/projects')
  })

  it.each([
    [1, 'novel'],
    [2, 'short'],
  ])('passes the template at index %i as %s', async (index, template) => {
    const { wrapper, session } = await readyForm()
    const spy = vi.spyOn(session, 'createProject').mockResolvedValue(true)
    await wrapper.findAll('[aria-labelledby="np-template"] [role="radio"]')[index].trigger('click')
    await wrapper.find('form').trigger('submit')
    expect(spy).toHaveBeenCalledWith('/home/me/Novelink/My Novel', 'My Novel', null, template, false)
  })

  it('passes the selected group path and trims the name', async () => {
    const groups = [group({ id: 'g1', path: '/home/me/World' })]
    const { wrapper, session } = await readyForm({ groups })
    const spy = vi.spyOn(session, 'createProject').mockResolvedValue(true)
    await wrapper.find('#np-name').setValue('  My Novel  ')
    await wrapper.find('#np-group').setValue('g1')
    await wrapper.find('form').trigger('submit')
    expect(spy).toHaveBeenCalledWith('/home/me/Novelink/My Novel', 'My Novel', '/home/me/World', 'blank', false)
  })

  it('creates a group without opening it in group mode', async () => {
    const { wrapper, session, toast, router } = await readyForm()
    const project = vi.spyOn(session, 'createProject').mockResolvedValue(true)
    const groupSpy = vi.spyOn(session, 'createGroup').mockResolvedValue(true)
    await wrapper.findAll('[role="radio"]')[1].trigger('click')
    await wrapper.find('#np-name').setValue('World')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(groupSpy).toHaveBeenCalledWith('/home/me/Novelink/World', 'World', false)
    expect(project).not.toHaveBeenCalled()
    expect(toast.current).toMatchObject({ text: '已建立群組「World」 Created group "World"', kind: 'success' })
    expect(router.currentRoute.value.path).toBe('/projects')
    expect(primary().textContent).toContain('建立群組')
  })

  it('stays on the page with the form intact when the create is cancelled', async () => {
    const { wrapper, session, toast, router } = await readyForm()
    vi.spyOn(session, 'createProject').mockResolvedValue(false)
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/projects/new')
    expect(toast.current).toBeNull()
    expect(byId('np-name')?.value).toBe('My Novel')
    expect(primary().disabled).toBe(false)
  })

  it('stays on the page when a group create is cancelled', async () => {
    const { wrapper, session, router } = await readyForm()
    vi.spyOn(session, 'createGroup').mockResolvedValue(false)
    await wrapper.findAll('[role="radio"]')[1].trigger('click')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/projects/new')
    expect(primary().disabled).toBe(false)
  })

  it('toasts the pathExists message and keeps the form intact', async () => {
    const { wrapper, session, toast, router } = await readyForm()
    vi.spyOn(session, 'createProject').mockRejectedValue({ code: 'pathExists', message: 'exists' })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '這個位置已有 Novelink 資料庫，請換一個名稱或位置 A Novelink database already exists here. Choose another name or location.', kind: 'error' })
    expect(router.currentRoute.value.path).toBe('/projects/new')
    expect(byId('np-name')?.value).toBe('My Novel')
    expect(primary().disabled).toBe(false)
  })

  it('toasts other IPC error messages and stays on the page', async () => {
    const { wrapper, session, toast, router } = await readyForm()
    vi.spyOn(session, 'createProject').mockRejectedValue({ code: 'invalid', message: '名稱不合法' })
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(toast.current).toMatchObject({ text: '名稱不合法', kind: 'error' })
    expect(router.currentRoute.value.path).toBe('/projects/new')
    expect(primary().disabled).toBe(false)
  })

  it('disables submit while the request is pending', async () => {
    const { wrapper, session } = await readyForm()
    const spy = vi.spyOn(session, 'createProject').mockReturnValue(new Promise(() => {}))
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(primary().disabled).toBe(true)
    await wrapper.find('form').trigger('submit')
    expect(spy).toHaveBeenCalledTimes(1)
  })
})

describe('NewProjectView default location by kind', () => {
  function stored(values: Record<string, string>) {
    vi.mocked(getSetting).mockImplementation(async (key: string) => values[key] ?? null)
  }
  const kindRadio = (wrapper: VueWrapper, index: number) => wrapper.findAll('[role="radio"]')[index]!
  const browseButton = (wrapper: VueWrapper) => wrapper.find('.np-browse')

  it('swaps the location to the group default on kind change and back', async () => {
    stored({ defaultProjectsFolder: '"/p"', defaultGroupFolder: '"/g"' })
    const { wrapper } = setup()
    await flushPromises()
    expect(byId('np-location')?.value).toBe('/p')
    await kindRadio(wrapper, 1).trigger('click')
    await flushPromises()
    expect(byId('np-location')?.value).toBe('/g')
    await kindRadio(wrapper, 0).trigger('click')
    await flushPromises()
    expect(byId('np-location')?.value).toBe('/p')
  })

  it('uses the project path as the group default when sync is on', async () => {
    stored({ defaultProjectsFolder: '"/p"', defaultGroupFolder: '"/g"', groupFolderFollowsProject: 'true' })
    const { wrapper } = setup()
    await flushPromises()
    await kindRadio(wrapper, 1).trigger('click')
    await flushPromises()
    expect(byId('np-location')?.value).toBe('/p')
  })

  it('keeps a browsed location when the kind changes', async () => {
    stored({ defaultProjectsFolder: '"/p"', defaultGroupFolder: '"/g"' })
    vi.mocked(pickFolder).mockResolvedValue('/picked')
    const { wrapper } = setup()
    await flushPromises()
    await browseButton(wrapper).trigger('click')
    await flushPromises()
    await kindRadio(wrapper, 1).trigger('click')
    await flushPromises()
    expect(byId('np-location')?.value).toBe('/picked')
  })

  it('still swaps the location when Browse is cancelled', async () => {
    stored({ defaultProjectsFolder: '"/p"', defaultGroupFolder: '"/g"' })
    const { wrapper } = setup()
    await flushPromises()
    await browseButton(wrapper).trigger('click')
    await flushPromises()
    await kindRadio(wrapper, 1).trigger('click')
    await flushPromises()
    expect(byId('np-location')?.value).toBe('/g')
  })

})
