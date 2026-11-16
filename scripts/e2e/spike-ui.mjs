// Spike for ui-rebuild/01. Answers two questions in the real window and writes scripts/e2e/out/spike.json:
// 1) does the dev-profile binary load the Vite dev server, and does an edit show without a rebuild;
// 2) can a script drive a timeline drag, through the W3C actions API or synthetic pointer events.
// Usage: CARGO_TARGET_DIR=<dir> node scripts/e2e/spike-ui.mjs [--skip-build]
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { ensureTools, TOOLS } from './setup.mjs'
import { openSession } from './webdriver.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = join(ROOT, 'scripts', 'e2e', 'out')
const MARKER = 'NOVELINK_E2E_RUN'
const ELEMENT_KEY = 'element-6066-11e4-a52e-4f735466cecf'
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const targetDir = () => resolve(ROOT, process.env.CARGO_TARGET_DIR ?? join('src-tauri', 'target'))

function runProcesses(runId) {
  const needle = Buffer.from(`${MARKER}=${runId}\0`)
  const pids = []
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue
    try {
      if (readFileSync(`/proc/${entry}/environ`).includes(needle)) pids.push(Number(entry))
    } catch {
      // Exited while being read.
    }
  }
  return pids
}

async function until(check, ms, what) {
  const deadline = Date.now() + ms
  for (;;) {
    const value = await check().catch(() => false)
    if (value) return value
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await sleep(250)
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  const result = { fastLoop: {}, drag: {} }
  const tools = await ensureTools()
  const runId = randomUUID()
  const runDir = mkdtempSync(join(tmpdir(), 'novelink-spike-'))
  const env = { ...process.env }
  delete env.WAYLAND_DISPLAY
  Object.assign(env, {
    GDK_BACKEND: 'x11', XDG_SESSION_TYPE: 'x11', LIBGL_ALWAYS_SOFTWARE: '1', GALLIUM_DRIVER: 'llvmpipe',
    WEBKIT_DISABLE_DMABUF_RENDERER: '1',
    XDG_CONFIG_HOME: join(runDir, 'xdg', 'config'), XDG_DATA_HOME: join(runDir, 'xdg', 'data'), XDG_CACHE_HOME: join(runDir, 'xdg', 'cache'),
    PATH: `${tools.binDir}:${join(TOOLS, 'cargo', 'bin')}:${process.env.PATH}`, [MARKER]: runId,
  })
  for (const sub of ['config', 'data', 'cache']) mkdirSync(join(runDir, 'xdg', sub), { recursive: true })
  const children = []
  const start = (cmd, args, log, opts = {}) => {
    const fd = openSync(join(OUT, log), 'w')
    const child = spawn(cmd, args, { env, detached: true, stdio: ['ignore', fd, fd], cwd: ROOT, ...opts })
    child.on('error', () => {})
    children.push(child)
    return child
  }
  try {
    // A dev-profile binary has no custom-protocol feature, so it loads devUrl instead of the embedded dist.
    if (!process.argv.includes('--skip-build')) {
      const t0 = Date.now()
      const build = spawnSync('cargo', ['build', '--manifest-path', join(ROOT, 'src-tauri', 'Cargo.toml')], { env, stdio: 'inherit' })
      if (build.status !== 0) throw new Error('cargo build failed')
      result.fastLoop.buildSeconds = Math.round((Date.now() - t0) / 1000)
    }
    const app = join(targetDir(), 'debug', 'novelink')
    const fixtureFd = openSync(join(OUT, 'fixture.log'), 'w')
    const configDir = join(runDir, 'xdg', 'config', 'app.novelink.desktop')
    const fixture = spawnSync('cargo', ['run', '--manifest-path', join(ROOT, 'src-tauri', 'Cargo.toml'), '--example', 'e2e_fixture', '--', join(runDir, 'work'), configDir], { env, stdio: ['ignore', fixtureFd, fixtureFd] })
    closeSync(fixtureFd)
    if (fixture.status !== 0) throw new Error('fixture failed')

    start('pnpm', ['--config.verify-deps-before-run=false', 'dev'], 'vite.log')
    await until(async () => (await fetch('http://localhost:1420/')).ok, 60_000, 'vite on :1420')
    start(tools.xvfbRun, ['-a', '-s', '-screen 0 1440x900x24', tools.tauriDriver, '--port', '4444', '--native-port', '4445'], 'driver.log')
    await until(async () => (await (await fetch('http://127.0.0.1:4444/status')).json()).value?.ready, 30_000, 'tauri-driver')
    const session = await openSession('http://127.0.0.1:4444', app)
    const go = async (route) => { await session.execute('location.hash = arguments[0]', [`#/${route}`]); await sleep(900) }

    // 1) Fast loop.
    await sleep(3000)
    result.fastLoop.href = await session.execute('return location.href')
    result.fastLoop.loadsDevServer = String(result.fastLoop.href).startsWith('http://localhost:1420')
    const css = join(ROOT, 'src', 'styles', 'base.css')
    const original = readFileSync(css, 'utf8')
    const t1 = Date.now()
    appendFileSync(css, '\nbody { --spike-probe: "after-edit"; }\n')
    try {
      await until(async () => (await session.execute('return getComputedStyle(document.body).getPropertyValue("--spike-probe")')).includes('after-edit'), 15_000, 'HMR')
      result.fastLoop.editToVisibleMs = Date.now() - t1
    } catch (err) {
      result.fastLoop.editToVisibleMs = null
      result.fastLoop.error = err.message
    } finally {
      writeFileSync(css, original)
    }

    // 2) Drag. Open the fixture project first, as the smoke run does.
    await go('projects')
    await until(async () => session.execute("return document.body.innerText.includes('E2E 專案')"), 15_000, 'fixture project')
    await session.execute("const c=[...document.querySelectorAll('article.pc')].find((a)=>a.innerText.includes('E2E 專案')); c.setAttribute('data-e2e','target')")
    await session.click(await session.find('article[data-e2e="target"] button.pc__open'))
    await until(async () => (await session.execute('return location.hash')).startsWith('#/overview'), 15_000, 'overview')
    await go('timeline')
    await until(async () => (await session.findAll('[data-event-id]')).length > 0, 15_000, 'event blocks')
    const read = () => session.execute(`const els=[...document.querySelectorAll('[data-event-id]')];
      return els.map((e)=>({id:e.getAttribute('data-event-id'),style:e.getAttribute('style')||'',x:Math.round(e.getBoundingClientRect().left)}))`)
    const before = await read()
    const target = before[0].id
    const pick = () => session.find(`[data-event-id="${target}"]`)
    const move = async (label, fn) => {
      const prior = (await read()).find((e) => e.id === target)
      let error = null
      try { await fn() } catch (err) { error = err.message }
      await sleep(800)
      const after = (await read()).find((e) => e.id === target)
      result.drag[label] = { error, moved: !!after && (after.x !== prior.x || after.style !== prior.style), before: prior, after }
    }
    await move('webdriverActions', async () => {
      const el = await pick()
      await session.call('POST', '/actions', { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [
        { type: 'pointerMove', duration: 0, x: 0, y: 0, origin: { [ELEMENT_KEY]: el } },
        { type: 'pointerDown', button: 0 },
        { type: 'pointerMove', duration: 200, x: 40, y: 0, origin: 'pointer' },
        { type: 'pointerMove', duration: 200, x: 40, y: 0, origin: 'pointer' },
        { type: 'pointerUp', button: 0 },
      ] }] })
      await session.call('DELETE', '/actions').catch(() => {})
    })
    await move('syntheticPointerEvents', async () => {
      const out = await session.execute(`const el=document.querySelector('[data-event-id="'+arguments[0]+'"]');const r=el.getBoundingClientRect();
        const x=r.left+r.width/2,y=r.top+r.height/2,out=[];
        const fire=(t,dx)=>{try{el.dispatchEvent(new PointerEvent(t,{bubbles:true,cancelable:true,pointerId:1,pointerType:'mouse',isPrimary:true,button:0,buttons:t==='pointerup'?0:1,clientX:x+dx,clientY:y}))}catch(e){out.push(t+': '+e.message)}};
        fire('pointerdown',0);for(let i=1;i<=8;i++)fire('pointermove',i*10);fire('pointerup',80);return out`, [target])
      if (out.length) throw new Error(out.join('; '))
    })
    await session.delete().catch(() => {})
  } catch (err) {
    result.error = err.message
  } finally {
    for (const child of children) { try { process.kill(-child.pid, 'SIGTERM') } catch { /* gone */ } }
    await sleep(2000)
    for (const pid of runProcesses(runId)) { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
    result.leftovers = runProcesses(runId).length
    rmSync(runDir, { recursive: true, force: true })
    writeFileSync(join(OUT, 'spike.json'), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result, null, 2))
  }
}
main()
