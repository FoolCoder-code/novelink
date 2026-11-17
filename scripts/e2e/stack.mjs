// The test stack the e2e runners share: tools, a private XDG tree, the fixture, Xvfb with tauri-driver, and optionally Vite.
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { ensureTools, TOOLS } from './setup.mjs'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const OUT = join(ROOT, 'scripts', 'e2e', 'out')
export const DRIVER_PORT = 4444
export const NATIVE_PORT = 4445
/** The runner's own Vite port, so it never meets `pnpm tauri dev` on 1420. */
export const VITE_PORT = Number(process.env.E2E_VITE_PORT) || 1421
const MARKER = 'NOVELINK_E2E_RUN'
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export function targetDir() {
  return process.env.CARGO_TARGET_DIR ? resolve(ROOT, process.env.CARGO_TARGET_DIR) : join(ROOT, 'src-tauri', 'target')
}

/** Resolves true when `port` can be bound on localhost. */
function portFree(port) {
  return new Promise((done) => {
    const server = createServer()
    server.once('error', () => done(false))
    server.listen(port, '127.0.0.1', () => server.close(() => done(true)))
  })
}

/** Waits up to `ms` for every port to be free. Returns the ports still taken. */
async function waitPortsFree(ports, ms) {
  const deadline = Date.now() + ms
  for (;;) {
    const taken = []
    for (const port of ports) if (!(await portFree(port))) taken.push(port)
    if (taken.length === 0 || Date.now() > deadline) return taken
    await sleep(500)
  }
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

async function waitFor(check, ms) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (await check().catch(() => false)) return true
    await sleep(500)
  }
  return false
}

/** Creates the stack. Call `stop()` in a finally block. It returns the pids still alive after cleanup. */
export async function createStack({ outDir = OUT } = {}) {
  mkdirSync(outDir, { recursive: true })
  const tools = await ensureTools()
  const runId = randomUUID()
  const runDir = mkdtempSync(join(tmpdir(), 'novelink-e2e-'))
  for (const sub of ['config', 'data', 'cache']) mkdirSync(join(runDir, 'xdg', sub), { recursive: true })
  const env = stackEnv(runDir, runId, tools)
  const children = []
  const spawnLogged = (cmd, args, log) => {
    const fd = openSync(join(outDir, log), 'w')
    const child = spawn(cmd, args, { cwd: ROOT, env, detached: true, stdio: ['ignore', fd, fd] })
    child.on('error', () => {})
    children.push(child)
    return child
  }
  const driverUrl = `http://127.0.0.1:${DRIVER_PORT}`

  return {
    env,
    tools,
    runId,
    driverUrl,

    /** Writes the fixture project and group into the run's config folder. Returns the exit status. */
    writeFixture() {
      const fd = openSync(join(outDir, 'fixture.log'), 'w')
      const configDir = join(runDir, 'xdg', 'config', 'app.novelink.desktop')
      const done = spawnSync(
        'cargo',
        ['run', '--manifest-path', join(ROOT, 'src-tauri', 'Cargo.toml'), '--example', 'e2e_fixture', '--', join(runDir, 'work'), configDir],
        { env, stdio: ['ignore', fd, fd] },
      )
      closeSync(fd)
      return done.status
    },

    /** Starts Xvfb with tauri-driver. Returns an error message, or null when the driver answers. */
    async startDriver() {
      const taken = await waitPortsFree([DRIVER_PORT, NATIVE_PORT], 30_000)
      if (taken.length) return `port ${taken.join(', ')} still in use`
      spawnLogged(tools.xvfbRun, ['-a', '-s', '-screen 0 1440x900x24', tools.tauriDriver, '--port', String(DRIVER_PORT), '--native-port', String(NATIVE_PORT)], 'driver.log')
      const ready = await waitFor(async () => (await (await fetch(`${driverUrl}/status`)).json()).value?.ready, 30_000)
      return ready ? null : 'tauri-driver did not answer on /status within 30s'
    },

    /** Starts this checkout's Vite dev server. Returns an error message, or null when it answers. */
    async startVite() {
      // Vite listens on ::1, so a bind test on 127.0.0.1 misses a running one. Ask it instead of binding.
      const answers = () => fetch(`http://localhost:${VITE_PORT}/`).then((res) => res.ok, () => false)
      if ((await answers()) || !(await portFree(VITE_PORT))) {
        return `port ${VITE_PORT} is taken by another process; stop it or set E2E_VITE_PORT`
      }
      const vite = spawnLogged('pnpm', ['--config.verify-deps-before-run=false', 'dev', '--port', String(VITE_PORT)], 'vite.log')
      // Our own child must be the one answering, never someone else's server.
      const ready = await waitFor(async () => vite.exitCode === null && (await answers()), 60_000)
      return ready ? null : `vite did not start on :${VITE_PORT} within 60s, see vite.log`
    },

    async stop() {
      for (const child of children) signalGroup(child.pid, 'SIGTERM')
      for (const child of children) await waitExit(child, 5000)
      for (const child of children) signalGroup(child.pid, 'SIGKILL')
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
      const leftovers = runProcesses(runId)
      rmSync(runDir, { recursive: true, force: true })
      return leftovers
    },
  }
}
