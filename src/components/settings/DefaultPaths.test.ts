import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { pickFolder } from '@/api/dialog'
import { getSetting, setSetting } from '@/api/registry'
import { useSettingsStore } from '@/stores/settings'
import DefaultPaths from './DefaultPaths.vue'

vi.mock('@/api/dialog')
vi.mock('@/api/registry')

function stored(values: Record<string, string>) {
  vi.mocked(getSetting).mockImplementation(async (key: string) => values[key] ?? null)
}

async function mountSection(values: Record<string, string> = {}) {
  stored(values)
  const w = mount(DefaultPaths)
  await flushPromises()
  return w
}

const groupInput = (w: ReturnType<typeof mount>) => w.get<HTMLInputElement>('#default-group-folder').element
const switchEl = (w: ReturnType<typeof mount>) => w.get('[role="switch"]')

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  vi.mocked(setSetting).mockResolvedValue(undefined)
  vi.mocked(pickFolder).mockResolvedValue(null)
})

describe('DefaultPaths', () => {
  it('shows the project and group paths with bilingual labels', async () => {
    const w = await mountSection({
      defaultProjectsFolder: JSON.stringify('/p'),
      defaultGroupFolder: JSON.stringify('/g'),
    })
    expect(w.get('label[for="default-project-folder"]').text()).toBe('專案資料夾 Project folder')
    expect(w.get('label[for="default-group-folder"]').text()).toBe('群組資料夾 Group folder')
    expect(w.get<HTMLInputElement>('#default-project-folder').element.value).toBe('/p')
    expect(groupInput(w).value).toBe('/g')
  })

  it('renders a labelled switch that starts off, with its description in an info tip', async () => {
    const w = await mountSection()
    expect(switchEl(w).attributes('aria-checked')).toBe('false')
    const tip = w.get('.nl-switch .info-tip')
    // The bubble lives on the body; the button names it.
    const id = tip.get('button').attributes('aria-describedby')
    const bubble = [...document.querySelectorAll(`[id="${id}"]`)].at(-1)
    expect(bubble?.getAttribute('role')).toBe('tooltip')
    expect(bubble?.textContent).toContain('開啟時，群組預設位置與專案相同')
  })

  it('has no primary button', async () => {
    const w = await mountSection()
    expect(w.find('.nl-btn--primary').exists()).toBe(false)
  })

  it('leaves the group field enabled when sync is off', async () => {
    const w = await mountSection({ defaultGroupFolder: JSON.stringify('/g') })
    expect(groupInput(w).disabled).toBe(false)
    expect(w.findAll('.nl-btn')[1]!.attributes('disabled')).toBeUndefined()
  })

  it('disables the group field and shows the project path when sync is on', async () => {
    const w = await mountSection({
      defaultProjectsFolder: JSON.stringify('/p'),
      defaultGroupFolder: JSON.stringify('/g'),
      groupFolderFollowsProject: 'true',
    })
    expect(switchEl(w).attributes('aria-checked')).toBe('true')
    expect(groupInput(w).disabled).toBe(true)
    expect(groupInput(w).value).toBe('/p')
    expect(w.findAll('.nl-btn')[1]!.attributes('disabled')).toBeDefined()
  })

  it('toggles sync on and then off without changing the stored group path', async () => {
    const w = await mountSection({
      defaultProjectsFolder: JSON.stringify('/p'),
      defaultGroupFolder: JSON.stringify('/g'),
    })
    await switchEl(w).trigger('click')
    await flushPromises()
    await switchEl(w).trigger('click')
    await flushPromises()

    expect(setSetting).toHaveBeenCalledWith('groupFolderFollowsProject', 'true')
    expect(setSetting).toHaveBeenLastCalledWith('groupFolderFollowsProject', 'false')
    expect(setSetting).not.toHaveBeenCalledWith('defaultGroupFolder', expect.anything())
    expect(groupInput(w).value).toBe('/g')
    expect(useSettingsStore().groupFolder).toBe('/g')
  })

  it('browses the project folder and saves it under the existing key', async () => {
    vi.mocked(pickFolder).mockResolvedValue('/picked/p')
    const w = await mountSection()
    await w.findAll('.nl-btn')[0]!.trigger('click')
    await flushPromises()
    expect(pickFolder).toHaveBeenCalledWith('選擇專案資料夾 Choose project folder')
    expect(setSetting).toHaveBeenCalledWith('defaultProjectsFolder', '"/picked/p"')
    expect(w.get<HTMLInputElement>('#default-project-folder').element.value).toBe('/picked/p')
  })

  it('browses the group folder and saves it under its own key', async () => {
    vi.mocked(pickFolder).mockResolvedValue('/picked/g')
    const w = await mountSection()
    await w.findAll('.nl-btn')[1]!.trigger('click')
    await flushPromises()
    expect(pickFolder).toHaveBeenCalledWith('選擇群組資料夾 Choose group folder')
    expect(setSetting).toHaveBeenCalledWith('defaultGroupFolder', '"/picked/g"')
  })

  it('keeps the group path when browse is cancelled', async () => {
    const w = await mountSection({ defaultGroupFolder: JSON.stringify('/g') })
    await w.findAll('.nl-btn')[1]!.trigger('click')
    await flushPromises()
    expect(setSetting).not.toHaveBeenCalled()
    expect(groupInput(w).value).toBe('/g')
  })
})
