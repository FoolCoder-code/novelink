import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const tokens = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
const layer = (name: string) => Number(tokens.match(new RegExp(`--layer-${name}:\\s*(\\d+)`))?.[1])

describe('layer order', () => {
  it('stacks each overlay above every layer it can open from', () => {
    const order = ['island', 'focus', 'status', 'dialog', 'palette', 'menu', 'tip'].map(layer)
    expect(order.every(Number.isFinite)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(new Set(order).size).toBe(order.length)
  })
})
