import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { createType, type EffectiveType, type EntryType } from '@/api/world'
import { ENTITY_COLOR_TOKENS } from '@/db/entityVisual'
import { useDbStore } from '@/stores/db'
import { useSessionStore } from '@/stores/session'
import { useToastStore } from '@/stores/toast'
import NewTypeView from './NewTypeView.vue'

vi.mock('@/api/world')

const stub = { render: () => null }
const createdType: EntryType = { id: 't9', name: '勇者', color: 'entity-event', shape: 'diamond', sort: 0, systemKey: null, undeletable: false }
const mounted: VueWrapper[] = []
let pinia: Pinia
let router: Router

async function setup(kind: 'project' | 'group' = 'project') {
  pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().info = { kind, path: '/p', id: 'p1', name: 'N', groupStatus: null, groupId: null, groupFolder: null }
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db', component: stub },
      { path: '/db/new-type', component: NewTypeView },
      { path: '/db/:typeId', component: stub },
      { path: '/group/db', component: stub },
      { path: '/group/db/:typeId', component: stub },
    ],
  })
  await router.push('/db/new-type')
  const wrapper = mount(NewTypeView, { attachTo: document.body, global: { plugins: [pinia, router] } })
  mounted.push(wrapper)
  return wrapper
}

function existing(name: string): EffectiveType {
  return { entryType: { id: name, name, color: 'entity-item', shape: 'circle', sort: 0, systemKey: null, undeletable: false }, source: 'own' }
}

const nameInput = () => document.getElementById('nt-name') as HTMLInputElement
const radios = (group: string) => [...document.querySelectorAll<HTMLButtonElement>(`[aria-labelledby="${group}"] [role="radio"]`)]
const checkedIndex = (group: string) => radios(group).findIndex((b) => b.getAttribute('aria-checked') === 'true')
const primary = () => document.querySelector<HTMLButtonElement>('[data-ui="button:primary"]')!
async function typeName(text: string) {
  nameInput().value = text
  nameInput().dispatchEvent(new Event('input'))
  await flushPromises()
}
async function submit(wrapper: VueWrapper) {
  await wrapper.find('form').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  vi.mocked(createType).mockReset()
})
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  document.body.innerHTML = ''
})

describe('NewTypeView form', () => {
  it('is a page titled New type, with the name field focused and one primary button', async () => {
    await setup()
    expect(document.querySelector('h1')?.textContent).toContain('新增類型')
    expect(document.activeElement).toBe(nameInput())
    expect(document.querySelectorAll('[data-ui="button:primary"]')).toHaveLength(1)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('starts with the circle shape and the first color token, and shows five shapes and six colors', async () => {
    await setup()
    expect(radios('nt-shape')).toHaveLength(5)
    expect(checkedIndex('nt-shape')).toBe(0)
    expect(radios('nt-color')).toHaveLength(ENTITY_COLOR_TOKENS.length + 1)
    expect(checkedIndex('nt-color')).toBe(0)
  })

  it('updates the preview name as it is typed', async () => {
    await setup()
    await typeName('勇者')
    expect(document.querySelector('.nt__preview-name')?.textContent).toBe('勇者')
  })

  it('shows the color picker only while Custom is chosen', async () => {
    await setup()
    expect(document.querySelector('[data-ui="color-input"]')).toBeNull()
    radios('nt-color')[ENTITY_COLOR_TOKENS.length].click()
    await flushPromises()
    expect(document.querySelector('[data-ui="color-input"]')).not.toBeNull()
    radios('nt-color')[0].click()
    await flushPromises()
    expect(document.querySelector('[data-ui="color-input"]')).toBeNull()
  })

  it('cancels back to the db page', async () => {
    await setup()
    ;[...document.querySelectorAll('a')].find((a) => a.textContent?.includes('取消'))!.click()
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/db')
  })
})

describe('NewTypeView validation', () => {
  it('pushes the empty-name toast, marks and focuses the field, and does not submit', async () => {
    const wrapper = await setup()
    await submit(wrapper)
    expect(useToastStore().current).toMatchObject({ text: '請輸入名稱 Enter a name', kind: 'error' })
    expect(nameInput().getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(nameInput())
    expect(createType).not.toHaveBeenCalled()
  })

  it('refuses a name that matches an existing type, ignoring case and spaces', async () => {
    const wrapper = await setup()
    useDbStore().types.push(existing('Hero'))
    await typeName('  hero ')
    await submit(wrapper)
    expect(useToastStore().current?.text).toBe('已有同名類型 A type with this name exists')
    expect(createType).not.toHaveBeenCalled()
  })

  it('clears the invalid state once the name is fixed', async () => {
    const wrapper = await setup()
    await submit(wrapper)
    await typeName('勇者')
    expect(nameInput().getAttribute('aria-invalid')).toBeNull()
  })
})

describe('NewTypeView submit', () => {
  it('creates the type with the trimmed name, color and shape, refreshes, then opens it', async () => {
    vi.mocked(createType).mockResolvedValue(createdType)
    const wrapper = await setup()
    const refresh = vi.spyOn(useDbStore(), 'refresh').mockResolvedValue()
    await typeName('  勇者  ')
    radios('nt-shape')[1].click()
    radios('nt-color')[4].click()
    await flushPromises()
    await submit(wrapper)
    expect(createType).toHaveBeenCalledWith('勇者', 'entity-event', 'diamond')
    expect(refresh).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.path).toBe('/db/t9')
  })

  it.each(ENTITY_COLOR_TOKENS.map((token, i) => [token, i] as const))('passes the palette token %s to createType', async (token, index) => {
    vi.mocked(createType).mockResolvedValue(createdType)
    const wrapper = await setup()
    vi.spyOn(useDbStore(), 'refresh').mockResolvedValue()
    await typeName('勇者')
    radios('nt-color')[index].click()
    await flushPromises()
    await submit(wrapper)
    expect(createType).toHaveBeenCalledWith('勇者', token, 'circle')
  })

  it('stores a picked custom color as lowercase hex', async () => {
    vi.mocked(createType).mockResolvedValue(createdType)
    const wrapper = await setup()
    vi.spyOn(useDbStore(), 'refresh').mockResolvedValue()
    await typeName('勇者')
    radios('nt-color')[ENTITY_COLOR_TOKENS.length].click()
    await flushPromises()
    const picker = document.querySelector<HTMLInputElement>('[data-ui="color-input"]')!
    picker.value = '#aabbcc'
    picker.dispatchEvent(new Event('input'))
    await flushPromises()
    await submit(wrapper)
    expect(createType).toHaveBeenCalledWith('勇者', '#aabbcc', 'circle')
  })

  it('opens the created type under the group prefix in a group session', async () => {
    vi.mocked(createType).mockResolvedValue(createdType)
    const wrapper = await setup('group')
    vi.spyOn(useDbStore(), 'refresh').mockResolvedValue()
    await typeName('勇者')
    await submit(wrapper)
    expect(router.currentRoute.value.path).toBe('/group/db/t9')
  })

  it('still opens the type when the list refresh fails', async () => {
    vi.mocked(createType).mockResolvedValue(createdType)
    const wrapper = await setup()
    vi.spyOn(useDbStore(), 'refresh').mockRejectedValue(new Error('boom'))
    await typeName('勇者')
    await submit(wrapper)
    expect(router.currentRoute.value.path).toBe('/db/t9')
  })

  it('pushes the IPC error message as a toast and keeps the form on failure', async () => {
    const wrapper = await setup()
    vi.mocked(createType).mockRejectedValue({ code: 'sqlite', message: '寫入失敗' })
    await typeName('勇者')
    await submit(wrapper)
    expect(useToastStore().current).toMatchObject({ text: '寫入失敗', kind: 'error' })
    expect(router.currentRoute.value.path).toBe('/db/new-type')
    expect(nameInput().value).toBe('勇者')
  })

  it('pushes the create-failed toast for non-IPC errors', async () => {
    const wrapper = await setup()
    vi.mocked(createType).mockRejectedValue(new Error('net'))
    await typeName('勇者')
    await submit(wrapper)
    expect(useToastStore().current?.text).toBe('建立失敗 Create failed')
  })

  it('disables submit while the create is pending and creates only once', async () => {
    const wrapper = await setup()
    vi.mocked(createType).mockReturnValue(new Promise<EntryType>(() => {}))
    await typeName('勇者')
    await submit(wrapper)
    expect(primary().disabled).toBe(true)
    await wrapper.find('form').trigger('submit')
    expect(createType).toHaveBeenCalledOnce()
  })
})
