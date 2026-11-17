// Scenario runner for the real window. It builds a dev binary in its own target folder, starts this checkout's Vite and
// tauri-driver, runs the scenarios, and writes screenshots and layout facts to scripts/e2e/out/ui/.
// Exit code 0 only when every step and layout check passed. Usage: node scripts/e2e/ui.mjs [--skip-build] [--only pages]
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createStack, OUT, ROOT, sleep, targetDir } from './stack.mjs'
import { openSession } from './webdriver.mjs'
import { createContext } from './ui-context.mjs'
import selftest from './scenarios/selftest.mjs'
import gallery from './scenarios/gallery.mjs'
import pages from './scenarios/pages.mjs'
import { exitCodeFor, renderSummary, summarize } from '../../src/e2e/report.ts'

const SCENARIOS = [pages, gallery]
const outDir = join(OUT, 'ui')
const skipBuild = process.argv.includes('--skip-build')
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null

// Own target folder: the dev binary and the "tauri build --debug" binary must not overwrite each other.
const uiTarget = join(targetDir(), 'ui')
const app = join(uiTarget, 'debug', 'novelink')

function buildDev() {
  const started = Date.now()
  const res = spawnSync('cargo', ['build', '--manifest-path', join(ROOT, 'src-tauri', 'Cargo.toml'), '--target-dir', uiTarget], { stdio: 'inherit' })
  console.log(`dev build: ${Math.round((Date.now() - started) / 1000)}s`)
  return res.status === 0
}

async function main() {
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  const minWidth = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8')).app.windows[0].minWidth ?? 0
  const results = []
  const fail = (name, detail) => results.push({ name, ok: false, detail })
  let faults = []
  let widths = []

  const stack = await createStack({ outDir })
  try {
    if (!skipBuild && !buildDev()) fail('dev build', 'cargo build failed')
    else if (!existsSync(app)) fail('dev build', `no binary at ${app}`)
    if (results.length === 0 && stack.writeFixture() !== 0) fail('fixture', 'e2e_fixture failed, see out/ui/fixture.log')
    if (results.length === 0) {
      const problem = (await stack.startVite()) ?? (await stack.startDriver())
      if (problem) fail('stack', problem)
    }
    if (results.length === 0) {
      const session = await openSession(stack.driverUrl, app)
      try {
        await sleep(3000)
        const ctx = createContext({ session, outDir, minWidth })
        await selftest.run(ctx)
        if (ctx.steps.every((s) => s.ok)) {
          for (const scenario of SCENARIOS) if (!only || only === scenario.name) await scenario.run(ctx)
        } else {
          fail('selftest', 'the layout checks did not flag the injected faults; the real scenarios were not run')
        }
        results.push(...ctx.steps)
        faults = ctx.faults
        widths = ctx.widths
      } finally {
        await session.delete().catch(() => {})
      }
    }
  } catch (err) {
    fail('run', err.message)
  } finally {
    const leftovers = await stack.stop()
    results.push({ name: 'no leftover processes', ok: leftovers.length === 0, detail: `still running: ${leftovers.join(', ')}` })
  }

  writeFileSync(join(outDir, 'report.json'), JSON.stringify({ app, summary: summarize(results), widths, faults, results }, null, 2))
  console.log(renderSummary(results))
  console.log(`report: ${join(outDir, 'report.json')}`)
  process.exitCode = exitCodeFor(results)
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
