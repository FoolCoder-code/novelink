#!/usr/bin/env node
// Captures every route in src/dev/visual/routes.ts at 1440x900 with the headless shell.
// Usage: node scripts/visual/shots.mjs [--url http://127.0.0.1:1420] [--only a,b] [--theme light|dark] [--lang zh|zh+en|en]
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { parseArgs } from 'node:util'
import { ROUTES, routeUrl } from '../../src/dev/visual/routes.ts'
import { OUT_DIR, REPO_ROOT, chromeBinary, designDir } from './paths.mjs'

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    only: { type: 'string' },
    theme: { type: 'string', default: 'light' },
    lang: { type: 'string', default: 'zh+en' },
    port: { type: 'string', default: '1431' },
    budget: { type: 'string', default: '8000' },
    out: { type: 'string', default: OUT_DIR },
  },
})

const TYPES = { '.woff2': 'font/woff2', '.css': 'text/css', '.ttf': 'font/ttf', '.png': 'image/png' }

/** Serves the design fonts with CORS so the page can load them from the dev server origin. */
function startFontServer(fontsRoot) {
  return new Promise((resolveServer) => {
    const server = createServer((request, response) => {
      const relative = normalize(decodeURIComponent(request.url.replace(/^\/fonts\//, '')))
      const file = join(fontsRoot, relative)
      if (!file.startsWith(fontsRoot) || !existsSync(file) || !statSync(file).isFile()) {
        response.writeHead(404).end()
        return
      }
      response.writeHead(200, {
        'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        'Access-Control-Allow-Origin': '*',
      })
      createReadStream(file).pipe(response)
    })
    server.listen(0, '127.0.0.1', () => resolveServer(server))
  })
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      /* not up yet */
    }
    await new Promise((done) => setTimeout(done, 200))
  }
  throw new Error(`Dev server did not answer at ${url}`)
}

function startVite(port) {
  const child = spawn(join(REPO_ROOT, 'node_modules/.bin/vite'), ['--port', port, '--strictPort', '--host', '127.0.0.1'], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stderr.on('data', (chunk) => process.stderr.write(`[vite] ${chunk}`))
  return child
}

/** Runs the headless shell asynchronously: the font server lives in this process and must keep answering. */
function captureOne(binary, url, file, budget) {
  return new Promise((resolveCapture) => {
    const child = spawn(
      binary,
      [
        '--no-sandbox',
        '--disable-gpu',
        '--hide-scrollbars',
        '--font-render-hinting=none',
        '--enable-logging=stderr',
        '--v=0',
        '--window-size=1440,900',
        '--force-device-scale-factor=1',
        `--virtual-time-budget=${budget}`,
        `--screenshot=${file}`,
        url,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    )
    let stderr = ''
    child.stderr.on('data', (chunk) => (stderr += chunk))
    const timer = setTimeout(() => child.kill('SIGKILL'), 120_000)
    child.on('close', () => {
      clearTimeout(timer)
      resolveCapture({ ok: existsSync(file), stderr })
    })
  })
}

async function main() {
  const design = designDir()
  const fonts = await startFontServer(join(design, 'fonts'))
  const fontBase = `http://127.0.0.1:${fonts.address().port}/fonts`
  mkdirSync(values.out, { recursive: true })
  const binary = chromeBinary()
  const child = values.url ? null : startVite(values.port)
  const base = values.url ?? `http://127.0.0.1:${values.port}`
  const only = values.only ? new Set(values.only.split(',')) : null
  const manifest = []
  try {
    await waitForHttp(`${base}/`, 60_000)
    for (const route of ROUTES) {
      if (only && !only.has(route.name)) continue
      const url = routeUrl(route, { base, theme: values.theme, lang: values.lang, fontBase })
      const file = join(values.out, `${route.name}.png`)
      const { ok, stderr } = await captureOne(binary, url, file, values.budget)
      const consoleErrors = stderr.split('\n').filter((line) => /CONSOLE/.test(line) && /error|uncaught|exception|failed/i.test(line))
      manifest.push({ name: route.name, design: route.design, url, file, ok, consoleErrors })
      const tail = ok ? '' : ` ${stderr.split('\n').slice(-2).join(' ')}`
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${route.name}${consoleErrors.length ? ` (${consoleErrors.length} console errors)` : ''}${tail}`)
    }
  } finally {
    child?.kill()
    fonts.close()
  }
  writeFileSync(join(values.out, 'manifest.json'), JSON.stringify({ base, theme: values.theme, lang: values.lang, shots: manifest }, null, 2))
  const failed = manifest.filter((shot) => !shot.ok).length
  console.log(`${manifest.length - failed}/${manifest.length} captured into ${values.out}`)
  if (failed > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
