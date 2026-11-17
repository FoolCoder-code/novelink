// Opens the development gallery, checks its components in both themes at several widths, and checks the bundled fonts load.
const WIDTHS = [1400, 1000, 960]
const THEMES = ['light', 'dark']
const KINDS = ['button', 'input', 'select', 'slider', 'switch', 'tabs', 'icon', 'icon-button', 'axis', 'marker', 'stat', 'meter', 'row', 'disclosure', 'shape', 'panel', 'status', 'tag', 'menu', 'field', 'choice', 'switch-row', 'info-tip', 'stack', 'textarea', 'origin-badge', 'view-bar', 'field-box', 'image-box', 'chip-button', 'date-range']

export default {
  name: 'gallery',
  async run(ctx) {
    const opened = await ctx.step('open the gallery', async () => {
      await ctx.go('dev/ui')
      await ctx.waitFor(async () => (await ctx.session.findAll('[data-ui]')).length > 0, 'gallery components')
      const found = []
      for (const theme of THEMES) {
        for (const kind of KINDS) {
          const count = (await ctx.session.findAll(`section[data-theme="${theme}"] [data-ui^="${kind}"]`)).length
          if (count === 0) throw new Error(`no ${kind} in the ${theme} theme`)
          found.push(`${theme} ${kind} ${count}`)
        }
      }
      return found.join(', ')
    })
    if (!opened) return
    await ctx.step('the bundled fonts load', async () => {
      const loaded = await ctx.session.executeAsync(
        `const done = arguments[arguments.length - 1]
         Promise.all([document.fonts.load('14px "Noto Sans TC"', '字'), document.fonts.load('14px "Departure Mono"', '0')])
           .then(() => done([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, ''))))
           .catch((e) => done({ error: String(e) }))`,
      )
      if (loaded.error) throw new Error(loaded.error)
      for (const family of ['Noto Sans TC', 'Departure Mono']) {
        if (!loaded.includes(family)) throw new Error(`${family} did not load; loaded: ${[...new Set(loaded)].join(', ')}`)
      }
    })
    await ctx.step('the tabs and the switch work from the keyboard in the real window', async () => {
      const selected = () =>
        ctx.session.execute(
          `const tabs = document.querySelectorAll('section[data-theme="light"] [role="tablist"]')[0].querySelectorAll('[role="tab"]')
           return { selected: [...tabs].findIndex((t) => t.getAttribute('aria-selected') === 'true'), focused: [...tabs].findIndex((t) => t === document.activeElement) }`,
        )
      await ctx.session.execute(`document.querySelectorAll('section[data-theme="light"] [role="tablist"]')[0].querySelector('[role="tab"][aria-selected="true"]').focus()`)
      await ctx.session.press('ArrowRight')
      await ctx.sleep(200)
      const right = await selected()
      if (right.selected !== 1 || right.focused !== 1) throw new Error(`ArrowRight left selected=${right.selected} focused=${right.focused}`)
      await ctx.session.press('ArrowLeft')
      await ctx.sleep(200)
      const left = await selected()
      if (left.selected !== 0 || left.focused !== 0) throw new Error(`ArrowLeft left selected=${left.selected} focused=${left.focused}`)
      const checked = () => ctx.session.execute(`return document.getElementById('light-switch-pulse').checked`)
      await ctx.session.execute(`document.getElementById('light-switch-pulse').focus()`)
      const before = await checked()
      await ctx.session.press(' ')
      await ctx.sleep(200)
      if ((await checked()) === before) throw new Error('Space did not toggle the switch')
      // Put it back, so the page is as it was and the pulse lines start off.
      await ctx.session.press(' ')
      await ctx.sleep(200)
      if ((await checked()) !== before) throw new Error('Space did not turn the switch back')
    })
    await ctx.step('the context menu opens inside the window, laid over the page, and Escape closes it', async () => {
      await ctx.session.execute(`document.getElementById('dark-open-menu').click()`)
      await ctx.sleep(300)
      const menu = await ctx.session.execute(`const m = document.querySelector('[data-ui="context-menu"]'); if (!m) return null; const r = m.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: innerWidth, h: innerHeight, items: m.querySelectorAll('[role="menuitem"]').length, layered: m.hasAttribute('data-layered') }`)
      if (!menu) throw new Error('the context menu did not open')
      if (menu.left < 0 || menu.right > menu.w || menu.top < 0 || menu.bottom > menu.h) throw new Error(`the menu is outside the window: ${JSON.stringify(menu)}`)
      if (menu.items !== 3 || !menu.layered) throw new Error(`items ${menu.items}, layered ${menu.layered}`)
      await ctx.check('gallery-context-menu')
      await ctx.session.execute(`document.querySelector('[data-ui="context-menu"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
      await ctx.sleep(200)
      if (await ctx.session.execute(`return !!document.querySelector('[data-ui="context-menu"]')`)) throw new Error('Escape did not close the menu')
    })
    await ctx.step('inherited fields are darkened and cannot be edited, in both themes', async () => {
      const seen = await ctx.session.execute(
        `const out = {}
         for (const theme of ['light', 'dark']) {
           const root = document.querySelector('section[data-theme="' + theme + '"]')
           const dark = [...root.querySelectorAll('.nl-slot__field [aria-disabled="true"], .nl-slot__field input[readonly]')].length
           const boxes = root.querySelectorAll('[data-ui="field-box"][aria-disabled="true"]').length
           const editable = root.querySelectorAll('.nl-slot__field input:not([readonly]):not([aria-disabled="true"])').length
           out[theme] = { dark, boxes, editable }
         }
         return out`,
      )
      for (const theme of ['light', 'dark']) {
        const t = seen[theme]
        if (t.dark < 5 || t.boxes < 2) throw new Error(`${theme}: ${JSON.stringify(t)}`)
      }
      return JSON.stringify(seen)
    })
    await ctx.check('gallery-pulse-off')
    await ctx.step('markers sit on their ticks and pulse peaks under their markers', async () => {
      // The pulse switch is off by default; turn it on with a real click, as a person would.
      const before = (await ctx.measure()).facts.alignment ?? []
      if (before.some((fact) => fact.kind === 'peak')) throw new Error('the pulse lines were on before the switch was turned on')
      await ctx.session.execute(`document.getElementById('light-switch-pulse').click()`)
      await ctx.sleep(300)
      const { facts, faults } = await ctx.measure()
      const alignment = facts.alignment ?? []
      const markers = alignment.filter((fact) => fact.kind === 'marker' && fact.referenceX !== null)
      const peaks = alignment.filter((fact) => fact.kind === 'peak' && fact.referenceX !== null)
      // Three first-of-month markers in each of the two themes, and one peak per marker of the main and the other lanes.
      if (markers.length < 6) throw new Error(`only ${markers.length} markers were matched to a tick`)
      if (peaks.length < 8) throw new Error(`only ${peaks.length} pulse peaks were matched to a marker`)
      const off = faults.filter((fault) => fault.check === 'misaligned')
      if (off.length > 0) throw new Error(off.map((fault) => `${fault.id} ${fault.detail}`).join('; '))
      return `${markers.length} markers on ticks, ${peaks.length} peaks under markers`
    })
    for (const width of WIDTHS) {
      let label = String(width)
      const resized = await ctx.step(`resize to ${width}px`, async () => {
        const detail = await ctx.resize(width)
        label = String(ctx.widths.at(-1).actual)
        return detail
      })
      if (!resized) continue
      await ctx.go('dev/ui')
      await ctx.sleep(500)
      await ctx.check(`gallery@${label}`)
    }
  },
}
