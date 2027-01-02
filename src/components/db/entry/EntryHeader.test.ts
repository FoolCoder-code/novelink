import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useLanguageStore } from '@/stores/language'
import EntryHeader from './EntryHeader.vue'

beforeEach(() => {
  setActivePinia(createPinia())
})

const stub = { render: () => null }

const baseProps = {
  typeId: 't1',
  entryId: 'e1',
  entryName: '林默',
  typeName: '角色',
  typeShape: 'circle',
  typeColor: 'entity-character',
  source: 'own' as const,
  tab: 'profile' as const,
}

async function mountAt(path: string, props: Record<string, unknown> = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/db/:typeId/:entryId', component: stub },
      { path: '/db/:typeId/:entryId/relations', component: stub },
      { path: '/db/:typeId/:entryId/appearances', component: stub },
      { path: '/group/db/:typeId/:entryId', component: stub },
      { path: '/group/db/:typeId/:entryId/relations', component: stub },
      { path: '/group/db/:typeId/:entryId/appearances', component: stub },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(EntryHeader, {
    props: { ...baseProps, ...props },
    global: { plugins: [router] },
  })
  await flushPromises()
  return wrapper
}

const writeText = vi.fn()

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('EntryHeader', () => {
  it('shows only English tab labels when primary is English and secondary is off', async () => {
    const language = useLanguageStore()
    language.setPrimary('en')
    language.setSecondary('off')
    const tabs = (await mountAt('/db/t1/e1')).find('.eh__tabs').text()
    expect(tabs).toContain('Profile')
    expect(tabs).not.toContain('資料')
    language.setPrimary('zh-Hant')
    language.setSecondary('en')
  })

  it('shows the breadcrumb, title and mention', async () => {
    const wrapper = await mountAt('/db/t1/e1')
    expect(wrapper.find('.eh__crumb').text()).toBe('角色 / 林默')
    expect(wrapper.find('h1').text()).toBe('林默')
    expect(wrapper.find('.eh__mention').text()).toBe('{{林默}}')
    expect(wrapper.find('.nl-etag').text()).toContain('角色')
  })

  it('puts the type tag right of the name and the group hint beside the source mark', async () => {
    const wrapper = await mountAt('/db/t1/e1', { source: 'overridden' })
    expect(wrapper.find('.eh__name h1 + .nl-etag').exists()).toBe(true)
    expect(wrapper.find('.eh__mark + .eh__hint').text()).toContain('這是群組條目')
    expect((await mountAt('/db/t1/e1', { source: 'own' })).find('.eh__hint').exists()).toBe(false)
  })

  it('marks group and overridden sources with text and leaves own entries unmarked', async () => {
    expect((await mountAt('/db/t1/e1', { source: 'group' })).find('.ob--group .ob__text').text()).toBe('群組 Group')
    expect((await mountAt('/db/t1/e1', { source: 'overridden' })).find('.eh__mark').text()).toBe('● 覆寫 Overridden')
    expect((await mountAt('/db/t1/e1', { source: 'own' })).find('.eh__mark, .ob--group').exists()).toBe(false)
  })

  it('copies the mention and shows feedback that clears after about 2 seconds', async () => {
    vi.useFakeTimers()
    const wrapper = await mountAt('/db/t1/e1')
    const copy = wrapper.findAll('button').find((b) => b.text() === '複製引用 Copy @')!
    await copy.trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('{{林默}}')
    expect(wrapper.find('[role="status"]').text()).toBe('已複製 Copied')
    vi.advanceTimersByTime(2000)
    await flushPromises()
    expect(wrapper.find('[role="status"]').text()).toBe('')
  })

  it('does not show copied feedback when the clipboard fails', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    const wrapper = await mountAt('/db/t1/e1')
    const copy = wrapper.findAll('button').find((b) => b.text() === '複製引用 Copy @')!
    await copy.trigger('click')
    await flushPromises()
    expect(wrapper.find('[role="status"]').text()).toBe('')
  })

  it('renders one primary save button that is disabled unless canSave', async () => {
    const wrapper = await mountAt('/db/t1/e1')
    const primary = wrapper.findAll('.nl-btn--primary')
    expect(primary).toHaveLength(1)
    expect(primary[0].text()).toBe('儲存 Save')
    expect(primary[0].attributes('disabled')).toBeDefined()
  })

  it('emits save when enabled and shows the saving state while saving', async () => {
    const enabled = await mountAt('/db/t1/e1', { canSave: true })
    await enabled.find('.nl-btn--primary').trigger('click')
    expect(enabled.emitted('save')).toHaveLength(1)

    const saving = await mountAt('/db/t1/e1', { canSave: true, saving: true })
    const button = saving.find('.nl-btn--primary')
    expect(button.text()).toBe('儲存中… Saving')
    expect(button.attributes('disabled')).toBeDefined()
    await button.trigger('click')
    expect(saving.emitted('save')).toBeUndefined()
  })

  it('links the three tabs under the db prefix and marks the active one', async () => {
    const wrapper = await mountAt('/db/t1/e1', { tab: 'relations' })
    const links = wrapper.findAll('nav a')
    expect(links.map((a) => a.attributes('href'))).toEqual([
      '/db/t1/e1',
      '/db/t1/e1/relations',
      '/db/t1/e1/appearances',
    ])
    expect(links.map((a) => a.attributes('aria-current'))).toEqual([undefined, 'page', undefined])
  })

  it('uses the group prefix when the route is under /group', async () => {
    const wrapper = await mountAt('/group/db/t1/e1', { tab: 'profile' })
    const links = wrapper.findAll('nav a')
    expect(links.map((a) => a.attributes('href'))).toEqual([
      '/group/db/t1/e1',
      '/group/db/t1/e1/relations',
      '/group/db/t1/e1/appearances',
    ])
    expect(links[0].attributes('aria-current')).toBe('page')
  })
})

describe('EntryHeader handle', () => {
  it('shows the handle as the mention when given', async () => {
    const wrapper = await mountAt('/db/t1/e1', { handle: 'Test' })
    expect(wrapper.find('.eh__mention').text()).toBe('{{Test}}')
  })

  it('copies the handle mention', async () => {
    const wrapper = await mountAt('/db/t1/e1', { handle: 'Test' })
    const copy = wrapper.findAll('button').find((b) => b.text() === '複製引用 Copy @')!
    await copy.trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('{{Test}}')
  })

  it('shows the conflict marker only when the handle conflicts', async () => {
    expect((await mountAt('/db/t1/e1', { handle: 'Test' })).find('.eh__conflict').exists()).toBe(false)
    const wrapper = await mountAt('/db/t1/e1', { handle: 'Test', handleConflict: true })
    expect(wrapper.find('.eh__conflict').text()).toBe('代號衝突 Handle conflict')
  })

  it('shows the save button on every tab and keeps the live region', async () => {
    const wrapper = await mountAt('/db/t1/e1', { canSave: true, tab: 'appearances' })
    expect(wrapper.find('.nl-btn--primary').exists()).toBe(true)
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
  })
})

describe('EntryHeader delete control', () => {
  it('shows delete only for entries this file owns and emits delete', async () => {
    const hidden = await mountAt('/db/t1/e1', { deletable: false })
    expect(hidden.findAll('button').map((b) => b.text())).not.toContain('刪除 Delete')
    hidden.unmount()

    const wrapper = await mountAt('/db/t1/e1', { deletable: true })
    const del = wrapper.findAll('button').find((b) => b.text() === '刪除 Delete')
    expect(del).toBeDefined()
    await del!.trigger('click')
    expect(wrapper.emitted('delete')).toHaveLength(1)
    expect(wrapper.findAll('.nl-btn--primary')).toHaveLength(1)
  })
})

describe('EntryHeader layout', () => {
  it('lets the action buttons shrink and wrap inside a narrow panel', () => {
    const sfc = readFileSync(resolve(process.cwd(), 'src/components/db/entry/EntryHeader.vue'), 'utf8')
    const rule = sfc.slice(sfc.indexOf('.eh__actions {'), sfc.indexOf('}', sfc.indexOf('.eh__actions {')))
    expect(rule).toMatch(/flex:\s*0 1 auto/)
    expect(rule).toMatch(/min-width:\s*0/)
  })
})
