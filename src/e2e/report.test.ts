import { describe, expect, it } from 'vitest'
import { exitCodeFor, renderSummary, summarize, type SmokeResult } from './report'

const PASS: SmokeResult = { name: 'title', ok: true, detail: '' }
const FAIL: SmokeResult = { name: 'fonts', ok: false, detail: 'serif not loaded' }

describe('summarize', () => {
  it('counts passes and lists failures in order', () => {
    expect(summarize([PASS, FAIL, { ...PASS, name: 'nav' }])).toEqual({
      total: 3,
      passed: 2,
      failed: ['fonts'],
    })
  })
})

describe('exitCodeFor', () => {
  it('is zero only when every check passed', () => {
    expect(exitCodeFor([PASS, { ...PASS, name: 'nav' }])).toBe(0)
    expect(exitCodeFor([PASS, FAIL])).toBe(1)
  })

  it('is non-zero when nothing ran', () => {
    expect(exitCodeFor([])).toBe(1)
  })
})

describe('renderSummary', () => {
  it('prints one line per check with the failure detail, then the total', () => {
    expect(renderSummary([PASS, FAIL])).toBe('PASS title\nFAIL fonts - serif not loaded\n1/2 passed')
  })
})
