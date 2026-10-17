import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GRAPH_SETTINGS_DEFAULTS,
  clearGraphPositions,
  getGraphData,
  getGraphPositions,
  getGraphSettings,
  setGraphPositions,
  setGraphSettings,
} from './graph'
import { call } from './ipc'
import { lastSavedAt, resetSaveStamp } from '@/stores/saveStamp'

vi.mock('./ipc', () => ({ call: vi.fn() }))

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

beforeEach(() => {
  vi.mocked(call).mockReset()
  resetSaveStamp()
})

describe('graph wrappers', () => {
  it('reads graph data and positions without a payload', async () => {
    const data = { version: 'v', nodes: [], edges: [] }
    vi.mocked(call).mockResolvedValueOnce(data)
    await expect(getGraphData()).resolves.toBe(data)
    expect(call).toHaveBeenLastCalledWith('graph_data')
    vi.mocked(call).mockResolvedValueOnce([])
    await expect(getGraphPositions()).resolves.toEqual([])
    expect(call).toHaveBeenLastCalledWith('graph_positions_get')
  })

  it('sends the positions batch and stamps the save', async () => {
    vi.mocked(call).mockResolvedValue(undefined)
    const positions = [{ entryId: 'e1', x: 1.5, y: -2, pinned: true }]
    await setGraphPositions(positions)
    expect(call).toHaveBeenLastCalledWith('graph_positions_set', { positions })
    expect(lastSavedAt.value).not.toBeNull()
  })

  it('clears positions and stamps the save', async () => {
    vi.mocked(call).mockResolvedValue(undefined)
    await clearGraphPositions()
    expect(call).toHaveBeenLastCalledWith('graph_positions_clear')
    expect(lastSavedAt.value).not.toBeNull()
  })

  it('reads settings and sends the patch for a merge', async () => {
    vi.mocked(call).mockResolvedValueOnce(GRAPH_SETTINGS_DEFAULTS)
    await expect(getGraphSettings()).resolves.toBe(GRAPH_SETTINGS_DEFAULTS)
    expect(call).toHaveBeenLastCalledWith('graph_settings_get')
    vi.mocked(call).mockResolvedValueOnce(GRAPH_SETTINGS_DEFAULTS)
    const patch = { display: { nodeSize: 2 } }
    await setGraphSettings(patch)
    expect(call).toHaveBeenLastCalledWith('graph_settings_set', { patch })
    expect(lastSavedAt.value).not.toBeNull()
  })
})

describe('graph settings defaults', () => {
  it('match the defaults declared in graph_settings.rs', () => {
    const rust = read('src-tauri/src/db/graph_settings.rs')
    const camel = (s: string) => s.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())
    const groups: Record<string, object> = {
      Filters: GRAPH_SETTINGS_DEFAULTS.filters,
      Display: GRAPH_SETTINGS_DEFAULTS.display,
      Forces: GRAPH_SETTINGS_DEFAULTS.forces,
    }
    let compared = 0
    for (const [type, fields] of Object.entries(groups)) {
      const block = rust.match(new RegExp(`impl Default for ${type} \\{([\\s\\S]*?)\\n\\}`))
      expect(block, type).not.toBeNull()
      for (const [, name, raw] of block![1].matchAll(/(\w+): ([^,\n]+),/g)) {
        const value = raw.trim()
        if (value !== 'true' && value !== 'false' && Number.isNaN(Number(value))) continue
        const expected = value === 'true' || value === 'false' ? value === 'true' : Number(value)
        expect((fields as Record<string, unknown>)[camel(name)], `${type}.${name}`).toEqual(expected)
        compared++
      }
    }
    expect(compared).toBe(11)
  })
})

it('wraps every graph command in commands/graph.rs and registers each one', () => {
  const wrappers = read('src/api/graph.ts')
  const commands = read('src-tauri/src/commands/graph.rs')
  const lib = read('src-tauri/src/lib.rs')
  const rust = [...commands.matchAll(/#\[tauri::command\(async\)\]\s*pub fn (\w+)/g)].map((m) => m[1])
  const used = [...wrappers.matchAll(/\bcall(?:<.*?>)?\(\s*'(\w+)'/g)].map((m) => m[1])
  expect(rust).toHaveLength(6)
  expect(used.sort()).toEqual([...rust].sort())
  for (const name of rust) {
    expect(lib).toContain(`commands::graph::${name}`)
  }
})
