import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useToastStore } from '@/stores/toast'
import DeveloperSettings from './DeveloperSettings.vue'

const UA = vi.spyOn(navigator, 'userAgent', 'get')
const writeText = vi.fn()

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('novelink.secondaryLanguage', 'en')
  setActivePinia(createPinia())
  vi.clearAllMocks()
  UA.mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)')
  writeText.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})

describe('DeveloperSettings', () => {
  it('shows the Linux log path on non-Windows systems', () => {
    const w = mount(DeveloperSettings)
    expect(w.get('.nl-developer__path').text()).toBe('~/.local/share/app.novelink.desktop/logs/novelink.log')
  })

  it('shows the Windows log path on Windows', () => {
    UA.mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')
    const w = mount(DeveloperSettings)
    expect(w.get('.nl-developer__path').text()).toBe('%LOCALAPPDATA%\\app.novelink.desktop\\logs\\novelink.log')
  })

  it('copies the path and confirms with one toast', async () => {
    const w = mount(DeveloperSettings)
    await w.get('button').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith('~/.local/share/app.novelink.desktop/logs/novelink.log')
    expect(useToastStore().current).toMatchObject({ text: '已複製日誌路徑 Log path copied', kind: 'success' })
    useToastStore().clear()
  })

  it('toasts an error when the copy fails', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    const w = mount(DeveloperSettings)
    await w.get('button').trigger('click')
    await flushPromises()
    expect(useToastStore().current).toMatchObject({ text: '無法複製路徑 Could not copy the path', kind: 'error' })
    useToastStore().clear()
  })

  it('renders no primary button', () => {
    expect(mount(DeveloperSettings).find('[data-ui="button:primary"]').exists()).toBe(false)
  })
})
