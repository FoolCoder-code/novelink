// A minimal W3C WebDriver client for tauri-driver. Uses the built-in fetch only.
const ELEMENT_KEY = 'element-6066-11e4-a52e-4f735466cecf'
const KEYS = {
  Control: '\uE009', Shift: '\uE008', Alt: '\uE00A', Enter: '\uE007', Escape: '\uE00C', Tab: '\uE004',
  Backspace: '\uE003', ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015',
}

/** Opens a session for the app binary at `application`. Resolves to a session handle. */
export async function openSession(baseUrl, application) {
  const created = await request(baseUrl, 'POST', '/session', {
    capabilities: { alwaysMatch: { 'tauri:options': { application } } },
  })
  return new Session(baseUrl, created.sessionId)
}

async function request(baseUrl, method, path, body) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  })
  const text = await res.text()
  const json = text ? JSON.parse(text) : {}
  if (!res.ok) throw new Error(`${json.value?.error ?? res.status}: ${json.value?.message ?? text}`)
  return json.value
}

class Session {
  constructor(baseUrl, id) {
    this.baseUrl = baseUrl
    this.id = id
  }

  call(method, path, body) {
    return request(this.baseUrl, method, `/session/${this.id}${path}`, body)
  }

  title() {
    return this.call('GET', '/title')
  }

  setWindowRect(width, height) {
    return this.call('POST', '/window/rect', { width, height, x: 0, y: 0 })
  }

  execute(script, args = []) {
    return this.call('POST', '/execute/sync', { script, args })
  }

  executeAsync(script, args = []) {
    return this.call('POST', '/execute/async', { script, args })
  }

  /** The first element matching `css`, or null when there is none. */
  async find(css) {
    try {
      const found = await this.call('POST', '/element', { using: 'css selector', value: css })
      return found[ELEMENT_KEY]
    } catch (err) {
      if (String(err.message).startsWith('no such element')) return null
      throw err
    }
  }

  async findAll(css) {
    const found = await this.call('POST', '/elements', { using: 'css selector', value: css })
    return found.map((el) => el[ELEMENT_KEY])
  }

  click(elementId) {
    return this.call('POST', `/element/${elementId}/click`, {})
  }

  windowRect() {
    return this.call('GET', '/window/rect')
  }

  /** Types `text` into the element. */
  sendKeys(elementId, text) {
    return this.call('POST', `/element/${elementId}/value`, { text })
  }

  /** Presses a chord such as "Control+k" or "Escape". Modifiers go down first and come up in reverse. */
  async press(chord) {
    const parts = chord.split('+').map((part) => KEYS[part] ?? part)
    const down = parts.map((value) => ({ type: 'keyDown', value }))
    const up = [...parts].reverse().map((value) => ({ type: 'keyUp', value }))
    await this.call('POST', '/actions', { actions: [{ type: 'key', id: 'keyboard', actions: [...down, ...up] }] })
    await this.call('DELETE', '/actions').catch(() => {})
  }

  async screenshot() {
    return Buffer.from(await this.call('GET', '/screenshot'), 'base64')
  }

  async delete() {
    await this.call('DELETE', '')
  }
}
