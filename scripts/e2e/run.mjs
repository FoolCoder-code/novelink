// Builds the debug app, writes the fixture, runs the smoke checks under Xvfb, and reports.
// Exit code 0 only when every check passed. Usage: node scripts/e2e/run.mjs [--skip-build]
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createStack, OUT, ROOT, targetDir } from './stack.mjs'
import { runSmoke } from './smoke.mjs'
import { exitCodeFor, renderSummary, summarize } from '../../src/e2e/report.ts'

function build() {
  const res = spawnSync(
    'pnpm',
    ['--config.verify-deps-before-run=false', 'tauri', 'build', '--debug', '--no-bundle'],
    { cwd: ROOT, stdio: 'inherit' },
  )
  return res.status === 0
}

async function main() {
  const skipBuild = process.argv.includes('--skip-build')
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  const results = []
  const fail = (name, detail) => results.push({ name, ok: false, detail })

  const stack = await createStack()
  if (!skipBuild && !build()) {
    fail('debug build', 'pnpm tauri build --debug failed')
  }
  const app = join(targetDir(), 'debug', 'novelink')
  if (results.length === 0 && !existsSync(app)) fail('debug build', `no binary at ${app}`)

  let leftovers = []
  try {
    if (results.length === 0) {
      const status = stack.writeFixture()
      if (status !== 0) fail('fixture', `e2e_fixture exited ${status}, see out/fixture.log`)
    }

    if (results.length === 0) {
      const problem = await stack.startDriver()
      if (problem) {
        fail('tauri-driver ready', problem)
      } else {
        const smoke = await runSmoke({ driverUrl: stack.driverUrl, application: app, outDir: OUT, log: console.log })
        results.push(...smoke)
      }
    }
  } catch (err) {
    fail('run', err.message)
  } finally {
    leftovers = await stack.stop()
    results.push({
      name: 'no leftover processes',
      ok: leftovers.length === 0,
      detail: `still running: ${leftovers.join(', ')}`,
    })
  }

  const report = {
    runId: stack.runId,
    app,
    tools: stack.tools?.versions,
    summary: summarize(results),
    results,
  }
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  console.log(renderSummary(results))
  console.log(`report: ${join(OUT, 'report.json')}`)
  process.exitCode = exitCodeFor(results)
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
