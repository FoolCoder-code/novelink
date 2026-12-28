import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROJECT_META_EMPTY, getProjectMeta, setProjectMeta, type ProjectMeta } from '@/api/projectMeta'
import { useToastStore } from '@/stores/toast'
import MetadataSettingsView from './MetadataSettingsView.vue'

vi.mock('@/api/projectMeta', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/projectMeta')>()),
  getProjectMeta: vi.fn(),
  setProjectMeta: vi.fn(),
}))

const stored: ProjectMeta = {
  ...PROJECT_META_EMPTY,
  title: '灰港之夜',
  author: 'Pac',
  language: 'zh-Hant',
  rights: '© 2026 Pac',
  subjects: ['奇幻', '港口'],
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(getProjectMeta).mockResolvedValue(structuredClone(stored))
  vi.mocked(setProjectMeta).mockImplementation(async (patch) => ({ ...stored, ...patch }) as ProjectMeta)
})

async function mountView() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/settings/project', component: { template: '<div />' } },
      { path: '/settings/project/metadata', component: MetadataSettingsView },
    ],
  })
  await router.push('/settings/project/metadata')
  const wrapper = mount(MetadataSettingsView, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

function button(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('.nl-settings-layout__actions button').find((item) => item.text().includes(text))!
}

function input(wrapper: ReturnType<typeof mount>, id: string) {
  return wrapper.find<HTMLInputElement>(`#${id}`)
}

describe('MetadataSettingsView', () => {
  it('shows the project shell with every sub-nav item and the metadata header', async () => {
    const wrapper = await mountView()
    expect(wrapper.find('h1').text()).toBe('專案設定 · 中繼資料 Project settings · Metadata')
    expect(wrapper.find('.nl-settings-layout__nav-title').text()).toBe('專案設定 Project')
    const links = wrapper.findAll('.nl-settings-layout__nav a')
    expect(links.map((link) => link.attributes('href'))).toEqual([
      '/settings/project/general',
      '/settings/project/metadata',
      '/settings/project/calendar',
      '/settings/project/location',
      '/settings/project/export',
      '/settings/project/danger',
    ])
    expect(links.map((link) => link.text())).toEqual(['一般 General', '中繼資料 Metadata', '曆法 Calendar', '群組與位置 Group and location', '別名與匯出 Aliases and export', '危險區 Danger zone'])
  })

  it('loads the stored fields and keeps Revert and Save disabled while clean', async () => {
    const wrapper = await mountView()
    expect(input(wrapper, 'meta-title').element.value).toBe('灰港之夜')
    expect(input(wrapper, 'meta-author').element.value).toBe('Pac')
    expect(wrapper.find<HTMLSelectElement>('#meta-language').element.value).toBe('zh-Hant')
    expect(wrapper.findAll('.nl-tag').map((tag) => tag.text().replace('×', '').trim())).toEqual(['奇幻', '港口'])
    expect(button(wrapper, 'Revert').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
  })

  it('enables Save on a change and Revert puts the stored value back', async () => {
    const wrapper = await mountView()
    await input(wrapper, 'meta-publisher').setValue('Gray Press')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeUndefined()
    expect(button(wrapper, 'Revert').attributes('disabled')).toBeUndefined()
    await button(wrapper, 'Revert').trigger('click')
    expect(input(wrapper, 'meta-publisher').element.value).toBe('')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
  })

  it('saves the draft and returns to clean', async () => {
    const wrapper = await mountView()
    await input(wrapper, 'meta-title').setValue('新書名')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(setProjectMeta).toHaveBeenCalledWith(expect.objectContaining({ title: '新書名', author: 'Pac' }))
    expect(button(wrapper, 'Save').attributes('disabled')).toBeDefined()
  })

  it('marks an overlong title invalid, shows one toast, and does not save', async () => {
    const wrapper = await mountView()
    await input(wrapper, 'meta-title').setValue('字'.repeat(201))
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(setProjectMeta).not.toHaveBeenCalled()
    expect(input(wrapper, 'meta-title').attributes('aria-invalid')).toBe('true')
    expect(input(wrapper, 'meta-author').attributes('aria-invalid')).toBe('false')
    expect(useToastStore().current?.text).toBe('請先修正標示的欄位 Fix the marked fields first')
    expect(useToastStore().current?.kind).toBe('error')
  })

  it('adds a subject on Enter and removes it with its button', async () => {
    const wrapper = await mountView()
    await input(wrapper, 'meta-subject-input').setValue('  懸疑  ')
    await input(wrapper, 'meta-subject-input').trigger('keydown', { key: 'Enter' })
    expect(wrapper.findAll('.nl-tag').map((tag) => tag.text().replace('×', '').trim())).toContain('懸疑')
    await wrapper.findAll('.nl-metadata__remove')[2]!.trigger('click')
    expect(wrapper.findAll('.nl-tag')).toHaveLength(2)
  })

  it('rejects an overlong subject through the same single toast', async () => {
    const wrapper = await mountView()
    await input(wrapper, 'meta-subject-input').setValue('字'.repeat(61))
    await input(wrapper, 'meta-subject-input').trigger('keydown', { key: 'Enter' })
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(setProjectMeta).not.toHaveBeenCalled()
    expect(input(wrapper, 'meta-subject-input').attributes('aria-invalid')).toBe('true')
  })

  it('reveals a free language code for Other and flags a malformed one', async () => {
    const wrapper = await mountView()
    expect(wrapper.find('#meta-language-code').exists()).toBe(false)
    await wrapper.find('#meta-language').setValue('custom')
    expect(wrapper.find('#meta-language-code').exists()).toBe(true)
    await wrapper.find('#meta-language-code').setValue('english!')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(setProjectMeta).not.toHaveBeenCalled()
    expect(wrapper.find('#meta-language-code').attributes('aria-invalid')).toBe('true')
  })

  it('reports a failed save through the toast and keeps the draft dirty', async () => {
    const wrapper = await mountView()
    vi.mocked(setProjectMeta).mockRejectedValueOnce(new Error('disk full'))
    await input(wrapper, 'meta-series').setValue('灰港')
    await button(wrapper, 'Save').trigger('click')
    await flushPromises()
    expect(useToastStore().current?.text).toContain('Action failed')
    expect(button(wrapper, 'Save').attributes('disabled')).toBeUndefined()
  })
})
