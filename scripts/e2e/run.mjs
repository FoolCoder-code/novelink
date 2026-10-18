// Builds the debug app, writes the fixture, runs the smoke checks under Xvfb, and reports.
// Exit code 0 only when every check passed. Usage: node scripts/e2e/run.mjs [--skip-build]
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { ensureTools, TOOLS } from './setup.mjs'
import { runSmoke } from './smoke.mjs'
import { exitCodeFor, renderSummary, summarize } from '../../src/e2e/report.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = join(ROOT, 'scripts', 'e2e', 'out')
const PORT = 4444
const NATIVE_PORT = 4445
const MARKER = 'NOVELINK_E2E_RUN'
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

function targetDir() {
  return process.env.CARGO_TARGET_DIR ? resolve(ROOT, process.env.CARGO_TARGET_DIR) : join(ROOT, 'src-tauri', 'target')
}

/** The environment for the test stack. Points XDG at the run folder and tags every process with the run id. */
function stackEnv(runDir, runId, tools) {
  const env = { ...process.env }
  delete env.WAYLAND_DISPLAY
  delete env.WEBKIT_DISABLE_COMPOSITING_MODE
  Object.assign(env, {
    GDK_BACKEND: 'x11',
    XDG_SESSION_TYPE: 'x11',
    LIBGL_ALWAYS_SOFTWARE: '1',
    GALLIUM_DRIVER: 'llvmpipe',
    WEBKIT_DISABLE_DMABUF_RENDERER: '1',
    XDG_CONFIG_HOME: join(runDir, 'xdg', 'config'),
    XDG_DATA_HOME: join(runDir, 'xdg', 'data'),
    XDG_CACHE_HOME: join(runDir, 'xdg', 'cache'),
    PATH: `${tools.binDir}:${join(TOOLS, 'cargo', 'bin')}:${process.env.PATH}`,
    [MARKER]: runId,
  })
  return env
}

/** Pids whose environment carries this run's marker. Only processes this run started inherit it. */
function runProcesses(runId) {
  const needle = Buffer.from(`${MARKER}=${runId}\0`)
  const pids = []
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue
    try {
      if (readFileSync(`/proc/${entry}/environ`).includes(needle)) pids.push(Number(entry))
    } catch {
      // The process exited while it was being read.
    }
  }
  return pids
}

function signalGroup(pgid, signal) {
  try {
    process.kill(-pgid, signal)
  } catch {
    // The group is already gone.
  }
}

async function waitExit(child, ms) {
  if (child.exitCode !== null || child.signalCode !== null) return
  await Promise.race([new Promise((done) => child.once('exit', done)), sleep(ms)])
}

/** Stops the stack this run started, then returns the processes that still carry the run marker. */
async function stopStack(child, runId) {
  signalGroup(child.pid, 'SIGTERM')
  await waitExit(child, 5000)
  signalGroup(child.pid, 'SIGKILL')
  for (let attempt = 0; attempt < 3 && runProcesses(runId).length > 0; attempt++) {
    for (const pid of runProcesses(runId)) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // Already exited.
      }
    }
    await sleep(500)
  }
  return runProcesses(runId)
}

async function waitForDriver(url, ms) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/status`)
      if (res.ok && (await res.json()).value?.ready) return true
    } catch {
      // Not listening yet.
    }
    await sleep(500)
  }
  return false
}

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

  const tools = await ensureTools()
  if (!skipBuild && !build()) {
    fail('debug build', 'pnpm tauri build --debug failed')
  }
  const app = join(targetDir(), 'debug', 'novelink')
  if (results.length === 0 && !existsSync(app)) fail('debug build', `no binary at ${app}`)

  const runId = randomUUID()
  const runDir = mkdtempSync(join(tmpdir(), 'novelink-e2e-'))
  let stack = null
  let leftovers = []
  try {
    for (const sub of ['config', 'data', 'cache']) mkdirSync(join(runDir, 'xdg', sub), { recursive: true })
    const env = stackEnv(runDir, runId, tools)
    const configDir = join(runDir, 'xdg', 'config', 'app.novelink.desktop')

    if (results.length === 0) {
      const logFd = openSync(join(OUT, 'fixture.log'), 'w')
      const fixture = spawnSync(
        'cargo',
        ['run', '--manifest-path', join(ROOT, 'src-tauri', 'Cargo.toml'), '--example', 'e2e_fixture', '--',
          join(runDir, 'work'), configDir],
        { env, stdio: ['ignore', logFd, logFd] },
      )
      closeSync(logFd)
      if (fixture.status !== 0) fail('fixture', `e2e_fixture exited ${fixture.status}, see out/fixture.log`)
    }

    if (results.length === 0) {
      const logFd = openSync(join(OUT, 'driver.log'), 'w')
      stack = spawn(
        tools.xvfbRun,
        ['-a', '-s', '-screen 0 1440x900x24', tools.tauriDriver, '--port', String(PORT), '--native-port', String(NATIVE_PORT)],
        { env, detached: true, stdio: ['ignore', logFd, logFd] },
      )
      stack.on('error', () => {})
      const url = `http://127.0.0.1:${PORT}`
      if (!(await waitForDriver(url, 30_000))) {
        fail('tauri-driver ready', 'tauri-driver did not answer on /status within 30s')
      } else {
        const smoke = await runSmoke({ driverUrl: url, application: app, outDir: OUT, log: console.log })
        results.push(...smoke)
      }
    }
  } catch (err) {
    fail('run', err.message)
  } finally {
    if (stack) leftovers = await stopStack(stack, runId)
    rmSync(runDir, { recursive: true, force: true })
    results.push({
      name: 'no leftover processes',
      ok: leftovers.length === 0,
      detail: `still running: ${leftovers.join(', ')}`,
    })
  }

  const report = {
    runId,
    app,
    tools: tools.versions,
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
