import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSetting, setSetting } from '@/api/registry'
import { useConfirmStore } from '@/stores/confirm'
import { useToastStore } from '@/stores/toast'
import type { SlotPreset } from '@/stores/slotPresets'
import SlotPresetsSettings from './SlotPresetsSettings.vue'

vi.mock('@/api/registry')

const status: SlotPreset = { id: 'p1', name: '狀態', kind: 'SELECT', options: ['存活', '死亡'], defaultValue: '存活' }
const note: SlotPreset = { id: 'p2', name: '備註', kind: 'LONG_TEXT' }
const tags: SlotPreset = { id: 'p3', name: '標籤', kind: 'MULTI_SELECT', options: ['主角', '配角'], defaultValue: ['主角'] }

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  vi.mocked(getSetting).mockResolvedValue(null)
  vi.mocked(setSetting).mockResolvedValue(undefined)
})

async function mountWith(list: SlotPreset[] | null) {
  if (list) vi.mocked(getSetting).mockResolvedValue(JSON.stringify(list))
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(SlotPresetsSettings, { global: { plugins: [pinia] } })
  await flushPromises()
  return wrapper
}

const rows = (w: Awaited<ReturnType<typeof mountWith>>) => w.findAll('.sp__row')
// Labels are bilingual when the secondary language is on, so match the leading text.
const button = (w: Awaited<ReturnType<typeof mountWith>>, text: string) =>
  w.findAll('button').find((b) => b.text().startsWith(text))!
const name = (w: Awaited<ReturnType<typeof mountWith>>) => w.get<HTMLInputElement>('#slot-preset-name')
const kindRadio = (w: Awaited<ReturnType<typeof mountWith>>, kindText: string) =>
  w.findAll('[role="radio"]').find((r) => r.text() === kindText)!

describe('SlotPresetsSettings list', () => {
  it('shows an empty note when there are no presets', async () => {
    const w = await mountWith(null)
    expect(w.text()).toContain('尚無欄位預設')
    expect(rows(w)).toHaveLength(0)
  })

  it('lists each preset with its kind tag and an options or default summary', async () => {
    const w = await mountWith([status, note, tags])
    expect(rows(w).map((r) => r.get('.sp__name').text())).toEqual(['狀態', '備註', '標籤'])
    expect(rows(w)[0]!.get('.sp__kind').text()).toBe('SELECT')
    expect(rows(w)[0]!.get('.sp__summary').text()).toContain('2 個選項')
    expect(rows(w)[0]!.get('.sp__summary').text()).toContain('預設 存活')
    expect(rows(w)[1]!.get('.sp__summary').text()).toContain('無預設值')
    expect(rows(w)[2]!.get('.sp__summary').text()).toContain('預設 主角')
  })

  it('reorders presets with the move buttons and saves the new order', async () => {
    const w = await mountWith([status, note])
    await w.get('[aria-label^="下移 狀態"]').trigger('click')
    await flushPromises()
    expect(rows(w).map((r) => r.get('.sp__name').text())).toEqual(['備註', '狀態'])
    expect(setSetting).toHaveBeenCalledWith('slotPresets', expect.stringContaining('"id":"p2"'))
  })

  it('sorts the view by name without changing the saved order', async () => {
    const w = await mountWith([status, note, tags])
    await w.findComponent({ name: 'UiViewBar' }).vm.$emit('update:sort', 'name')
    await flushPromises()
    expect(rows(w).map((r) => r.get('.sp__name').text())).toEqual(['備註', '標籤', '狀態'])
    expect(w.findAll('[aria-label^="上移"]')).toHaveLength(0)
  })

  it('copies a preset under a free name and keeps the copy after the source', async () => {
    const w = await mountWith([status, note])
    await rows(w)[0]!.findAll('button').find((b) => b.text().startsWith('複製'))!.trigger('click')
    await flushPromises()
    expect(rows(w).map((r) => r.get('.sp__name').text())).toEqual(['狀態', '狀態 副本', '備註'])
  })

  it('deletes only after the confirm store says yes', async () => {
    const w = await mountWith([status, note])
    const confirm = useConfirmStore()
    const ask = vi.spyOn(confirm, 'ask').mockResolvedValue(false)
    await rows(w)[0]!.findAll('button').find((b) => b.text().startsWith('刪除'))!.trigger('click')
    await flushPromises()
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ danger: true }))
    expect(rows(w)).toHaveLength(2)
    ask.mockResolvedValue(true)
    await rows(w)[0]!.findAll('button').find((b) => b.text().startsWith('刪除'))!.trigger('click')
    await flushPromises()
    expect(rows(w).map((r) => r.get('.sp__name').text())).toEqual(['備註'])
  })
})

describe('SlotPresetsSettings form', () => {
  it('adds a text preset with an optional blank default', async () => {
    const w = await mountWith([])
    await name(w).setValue('角色定位')
    await kindRadio(w, 'TEXT').trigger('click')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(setSetting).toHaveBeenCalledTimes(1)
    const saved = JSON.parse(vi.mocked(setSetting).mock.calls[0]![1]) as SlotPreset[]
    expect(saved).toEqual([{ id: expect.any(String), name: '角色定位', kind: 'TEXT' }])
    expect(rows(w).map((r) => r.get('.sp__name').text())).toEqual(['角色定位'])
  })

  it('adds a select preset from the options editor', async () => {
    const w = await mountWith([])
    await name(w).setValue('陣營')
    await kindRadio(w, 'SELECT').trigger('click')
    await button(w, '＋ 新增選項').trigger('click')
    await w.get('[aria-label^="選項 1 名稱"]').setValue('正派')
    await button(w, '＋ 新增選項').trigger('click')
    await w.get('[aria-label^="選項 2 名稱"]').setValue('反派')
    await w.get('form').trigger('submit')
    await flushPromises()
    const saved = JSON.parse(vi.mocked(setSetting).mock.calls.at(-1)![1]) as SlotPreset[]
    expect(saved[0]).toMatchObject({ name: '陣營', kind: 'SELECT', options: ['正派', '反派'] })
  })

  it('edits a preset in place and keeps one copy after a second save', async () => {
    const w = await mountWith([note])
    await rows(w)[0]!.findAll('button').find((b) => b.text().startsWith('編輯'))!.trigger('click')
    await flushPromises()
    expect(name(w).element.value).toBe('備註')
    await name(w).setValue('摘要')
    await w.get('form').trigger('submit')
    await name(w).setValue('概要')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(rows(w).map((r) => r.get('.sp__name').text())).toEqual(['概要'])
  })

  it('flags a duplicate name with one toast and keeps what was typed', async () => {
    const w = await mountWith([note])
    const toast = useToastStore()
    await name(w).setValue('備註')
    await kindRadio(w, 'TEXT').trigger('click')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(toast.current?.text).toContain('名稱不可重複')
    expect(name(w).attributes('aria-invalid')).toBe('true')
    expect(name(w).element.value).toBe('備註')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('keeps the typed values and toasts once when the write fails', async () => {
    const w = await mountWith([])
    const toast = useToastStore()
    vi.mocked(setSetting).mockRejectedValue(new Error('disk full'))
    await name(w).setValue('陣營')
    await kindRadio(w, 'NUMBER').trigger('click')
    await w.get('#slot-preset-default').setValue('12')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(toast.current?.kind).toBe('error')
    expect(name(w).element.value).toBe('陣營')
    expect((w.get('#slot-preset-default').element as HTMLInputElement).value).toBe('12')
  })

  it('marks a number default that is not a number on the field', async () => {
    const w = await mountWith([])
    await name(w).setValue('年齡')
    await kindRadio(w, 'NUMBER').trigger('click')
    await w.get('#slot-preset-default').setValue('abc')
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(w.get('#slot-preset-default').attributes('aria-invalid')).toBe('true')
    expect(setSetting).not.toHaveBeenCalled()
  })

  it('offers a checkbox per option for a multi-select default', async () => {
    const w = await mountWith([])
    await kindRadio(w, 'MULTI-SELECT').trigger('click')
    await button(w, '＋ 新增選項').trigger('click')
    await w.get('[aria-label^="選項 1 名稱"]').setValue('主角')
    await flushPromises()
    await w.get('input[type="checkbox"][value="主角"]').setValue(true)
    expect(w.findAll('input[type="checkbox"]')).toHaveLength(1)
  })
})
