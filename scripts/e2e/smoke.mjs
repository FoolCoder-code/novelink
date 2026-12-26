// Smoke checks against a running Novelink debug build, driven through tauri-driver.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openSession } from './webdriver.mjs'

const PROJECT = 'E2E 專案'
const GROUP = 'E2E 群組'
const SCENE = '場景一 車站'
const SCENE_TEXT = '林默在車站等了一整夜'
const PAGES = ['overview', 'db', 'timeline', 'graph', 'write', 'settings/global', 'projects']
const SETTINGS_TABS = 'settings/global'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function waitFor(check, what, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await sleep(250)
  }
}

/**
 * Runs every check in order. A failed check is recorded and the run goes on.
 * Returns one result per check.
 */
export async function runSmoke({ driverUrl, application, outDir, log = console.log }) {
  const shots = join(outDir, 'screenshots')
  await mkdir(shots, { recursive: true })
  const results = []
  const session = await openSession(driverUrl, application)
  const shoot = async (name) => {
    const file = join(shots, `${name}.png`)
    await writeFile(file, await session.screenshot())
    return file
  }
  const go = async (route) => {
    await session.execute('location.hash = arguments[0]', [`#/${route}`])
    await sleep(700)
  }
  const bodyHas = async (text) => session.execute('return document.body.innerText.includes(arguments[0])', [text])
  const check = async (name, fn) => {
    try {
      const out = (await fn()) ?? {}
      const { detail = '', screenshot } = typeof out === 'string' ? { detail: out } : out
      results.push({ name, ok: true, detail: String(detail), screenshot })
    } catch (err) {
      const screenshot = await shoot(`failure-${results.length + 1}`).catch(() => undefined)
      results.push({ name, ok: false, detail: err.message, screenshot })
    }
    log(`${results.at(-1).ok ? 'PASS' : 'FAIL'} ${name}`)
  }
  const page = (name, route, extra) =>
    check(`page renders: ${name}`, async () => {
      await go(route)
      const hash = await session.execute('return location.hash')
      assert(hash === `#/${route}` || hash.startsWith(`#/${route}/`), `route is ${hash}`)
      if (extra) await extra()
      return { screenshot: await shoot(name.replace(/\W+/g, '-')) }
    })

  try {
    await waitFor(async () => (await session.execute('return document.readyState')) === 'complete', 'page load', 30_000)
    await sleep(3000)

    await check('app window title is Novelink', async () => {
      const title = await session.title()
      assert(title === 'Novelink', `title is "${title}"`)
    })

    await session.execute(
      "window.__e2eCsp = []; document.addEventListener('securitypolicyviolation', (e) => window.__e2eCsp.push(e.violatedDirective))",
    )

    await check('projects list shows the fixture project and group', async () => {
      await go('projects')
      await waitFor(() => bodyHas(PROJECT), `"${PROJECT}" in the list`)
      assert(await bodyHas(GROUP), `"${GROUP}" not in the list`)
      return { screenshot: await shoot('projects') }
    })

    await check('opening the project loads the overview', async () => {
      await session.execute(
        // The open button names the project itself in the folder stack, and sits in its card in the list view.
        "const open = [...document.querySelectorAll('button.pc__open')].find((b) => b.innerText.includes(arguments[0]) || b.closest('article.pc')?.innerText.includes(arguments[0])); if (open) open.setAttribute('data-e2e', 'target')",
        [PROJECT],
      )
      const button = await session.find('button[data-e2e="target"]')
      assert(button, `no open button for "${PROJECT}"`)
      await session.click(button)
      await waitFor(async () => (await session.execute('return location.hash')).startsWith('#/overview'), 'overview route')
    })

    await page('db', 'db', async () => {
      await waitFor(() => bodyHas('林默'), 'entry 林默 in the list')
      assert(await bodyHas('蘇晴'), 'project entry 蘇晴 missing')
    })

    await check('fonts load: serif and mono', async () => {
      const result = await session.executeAsync(
        `const done = arguments[arguments.length - 1];
         Promise.all([document.fonts.load('17px "Noto Serif TC"'), document.fonts.load('11px "Departure Mono"')])
           .then(() => done({
             serif: document.fonts.check('17px "Noto Serif TC"'),
             mono: document.fonts.check('11px "Departure Mono"'),
           }), (e) => done({ error: String(e) }));`,
      )
      assert(!result.error, `font load failed: ${result.error}`)
      assert(result.serif && result.mono, `serif=${result.serif} mono=${result.mono}`)
      return `serif=${result.serif} mono=${result.mono}`
    })

    await check('timeline shows event blocks at numeric positions', async () => {
      await go('timeline')
      const ok = await waitFor(async () => {
        const blocks = await session.findAll('[data-event-id]')
        return blocks.length > 0 && blocks
      }, 'event blocks', 15_000)
      const style = await session.execute(
        'const el = document.querySelector("[data-event-id]"); return el.getAttribute("style") || ""',
      )
      assert(/-?\d+(\.\d+)?px|translate|left|top/.test(style), `no numeric position in style "${style}"`)
      return { detail: `${ok.length} event block(s)`, screenshot: await shoot('timeline') }
    })

    await check('writing page opens a scene and shows its text', async () => {
      await go('write')
      await session.execute(
        `const el = [...document.querySelectorAll('button,a,[role="treeitem"],[role="option"],li,div,span')]
           .find((e) => e.childElementCount === 0 && e.textContent.trim() === arguments[0]);
         if (el) el.click();`,
        [SCENE],
      )
      await waitFor(() => bodyHas(SCENE_TEXT), `scene text "${SCENE_TEXT}"`)
      return { screenshot: await shoot('write') }
    })

    await check('global settings tabs switch', async () => {
      await go(SETTINGS_TABS)
      const tabs = await session.findAll('.nl-settings-nav a')
      assert(tabs.length > 1, `only ${tabs.length} page(s)`)
      for (const tab of tabs) {
        await session.click(tab)
        const shown = await session.execute("return document.querySelectorAll('.nl-settings-nav [aria-current=\"page\"]').length")
        assert(shown === 1, `${shown} pages marked as open after a click`)
      }
      return { detail: `${tabs.length} pages`, screenshot: await shoot('settings-global') }
    })

    await page('overview', 'overview')
    await page('graph', 'graph')
    await page('timeline page', 'timeline')
    await page('writing', 'write')

    await check('no securitypolicyviolation after navigating the main pages', async () => {
      for (const route of PAGES) {
        await go(route)
      }
      const violations = await session.execute('return window.__e2eCsp || []')
      assert(violations.length === 0, `${violations.length} violation(s): ${violations.join(', ')}`)
    })

    await check('titlebar maximize button is clickable', async () => {
      const button = await session.find(
        'button[aria-label="最大化"],button[aria-label="Maximize"],button[aria-label="還原"],button[aria-label="Restore"]',
      )
      assert(button, 'maximize/restore button not found')
      await session.click(button)
    })

    await check('titlebar minimize button is clickable', async () => {
      const button = await session.find('button[aria-label="最小化"],button[aria-label="Minimize"]')
      assert(button, 'minimize button not found')
      await session.click(button)
    })
  } finally {
    await session.delete().catch((err) => log(`delete session: ${err.message}`))
  }
  return results
}
