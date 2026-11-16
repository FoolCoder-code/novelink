// What a scenario can do in the real window: move, click, type, press keys, resize, look, and run the layout checks.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { collectFacts } from './facts.mjs'
import { describeFaults, layoutFaults } from '../../src/e2e/layoutChecks.ts'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const safe = (name) => name.replace(/[^\w.@-]+/g, '-')

export function createContext({ session, outDir, minWidth, log = console.log }) {
  const steps = []
  const faults = []
  const widths = []

  async function waitFor(check, what, ms = 15_000) {
    const deadline = Date.now() + ms
    for (;;) {
      const value = await check()
      if (value) return value
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
      await sleep(250)
    }
  }

  async function shot(name) {
    await mkdir(join(outDir, 'screenshots'), { recursive: true })
    const file = join(outDir, 'screenshots', `${safe(name)}.png`)
    await writeFile(file, await session.screenshot())
    return file
  }

  const ctx = {
    session,
    steps,
    faults,
    widths,
    fixture: { project: 'E2E 專案' },
    sleep,
    waitFor,
    shot,

    /** Runs one named step. A throw fails the step and the scenario goes on. */
    async step(name, fn) {
      let result
      try {
        const out = (await fn()) ?? ''
        result = { name, ok: true, detail: String(out) }
      } catch (err) {
        result = { name, ok: false, detail: err.message, screenshot: await shot(`failure-${steps.length + 1}`).catch(() => undefined) }
      }
      steps.push(result)
      log(`${result.ok ? 'PASS' : 'FAIL'} ${name}${result.ok ? '' : ` - ${result.detail}`}`)
      return result.ok
    },

    async go(route) {
      await session.execute('location.hash = arguments[0]', [`#/${route}`])
      await sleep(700)
    },

    hash: () => session.execute('return location.hash'),
    bodyHas: (text) => session.execute('return document.body.innerText.includes(arguments[0])', [text]),

    /** Clicks the first visible control whose text or aria-label is exactly `text`. */
    async click(text, selector = 'button,[role=tab],[role=button],a') {
      const marked = await session.execute(
        `document.querySelectorAll('[data-e2e-target]').forEach((e) => e.removeAttribute('data-e2e-target'))
         const hit = [...document.querySelectorAll(arguments[1])].find((e) =>
           (e.getAttribute('aria-label') === arguments[0] || e.textContent.trim() === arguments[0]) && e.getBoundingClientRect().width > 0)
         if (hit) hit.setAttribute('data-e2e-target', '1')
         return !!hit`,
        [text, selector],
      )
      if (!marked) throw new Error(`no control "${text}"`)
      try {
        await session.click(await session.find('[data-e2e-target]'))
      } finally {
        await session.execute("document.querySelector('[data-e2e-target]')?.removeAttribute('data-e2e-target')")
      }
    },

    async type(css, text) {
      const el = await session.find(css)
      if (!el) throw new Error(`no element ${css}`)
      await session.sendKeys(el, text)
    },

    press: (chord) => session.press(chord),

    /** Resizes the window and reads the width it really got. Fails when the request had no effect. */
    async resize(width, height = 800) {
      const before = await session.execute('return innerWidth')
      await session.setWindowRect(width, height)
      await sleep(700)
      const actual = await session.execute('return innerWidth')
      const honored = Math.abs(actual - width) <= 2
      const clamped = width < minWidth && Math.abs(actual - minWidth) <= 2
      if (!honored && !clamped) throw new Error(`asked for ${width}px, window is ${actual}px (was ${before}px)`)
      widths.push({ requested: width, actual, clamped })
      return `${width}px asked, ${actual}px real${clamped ? ' (window minimum)' : ''}`
    },

    /** Measures the page. Returns the facts and the layout faults. */
    async measure() {
      const facts = await session.execute(`return (${collectFacts.toString()})()`)
      return { facts, faults: layoutFaults(facts) }
    },

    /** Runs the layout checks as a step. Facts and a screenshot are kept under the label. */
    async check(label) {
      const { facts, faults: found } = await ctx.measure()
      await mkdir(join(outDir, 'facts'), { recursive: true })
      await writeFile(join(outDir, 'facts', `${safe(label)}.json`), JSON.stringify({ label, faults: found, ...facts }, null, 2))
      faults.push(...found.map((f) => ({ label, ...f })))
      const screenshot = await shot(label).catch(() => undefined)
      const result = { name: `layout: ${label}`, ok: found.length === 0, detail: describeFaults(found), screenshot }
      steps.push(result)
      log(`${result.ok ? 'PASS' : 'FAIL'} ${result.name}${result.ok ? '' : ` - ${result.detail}`}`)
    },
  }
  return ctx
}
